import { analyzeNarration, DEFAULT_VOICE_STYLE, type NarrationSegment, type VoiceStyle } from '../../../shared/narration';
import { concat, processVoiceSegment, silence } from '../../audio/voice-chain';
import { allProviders, FS, type NarrationProvider, type VoiceEntry } from './providers';

/**
 * Natural Voice Engine: analiza el guion (papel, énfasis, pausas por sentido), sintetiza frase a frase con el
 * proveedor de la voz elegida aplicando solo lo que ese motor admite, procesa cada frase (EQ, compresión,
 * nivelación) y monta cada escena con pausas por sentido. Devuelve el audio por escena y la pausa que
 * debe seguirla, para que la línea de tiempo coloque escenas y subtítulos sobre la voz real.
 */
export interface SceneNarration {
  sceneId: string;
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  /** Pausa por sentido tras la escena (s). */
  gapAfterSec: number;
  segments: NarrationSegment[];
}

export interface NarrateOptions {
  voice: string;
  speed: number;
  style?: VoiceStyle;
  language: 'es' | 'en';
  onProgress?: (fraction: number, detail: string) => void;
}

export function providerFor(voice: string, providers = allProviders()): NarrationProvider {
  const p = providers.find((x) => x.owns(voice));
  if (!p) throw new Error(`No hay proveedor para la voz ${voice}`);
  return p;
}

/** Catálogo de voces de todos los proveedores (disponibles o no, con el motivo). */
export async function voiceCatalog(): Promise<VoiceEntry[]> {
  const all = await Promise.all(allProviders().map((p) => p.catalog().catch(() => [])));
  return all.flat();
}

/**
 * Voz por defecto: la mejor gratuita disponible. En español, la masculina expresiva de Chatterbox (la más
 * natural en las pruebas, pero lenta en CPU); si no está instalada, Piper Claude (clara y rápida).
 * Piper Aldo queda disponible, pero no por defecto: pronuncia peor (≈10 % de palabras mal entendidas por whisper).
 */
export async function defaultVoiceId(language: 'es' | 'en'): Promise<string> {
  const cat = (await voiceCatalog()).filter((v) => v.available && !v.paid);
  const pick =
    language === 'es'
      ? (cat.find((v) => v.id === 'chatterbox:aldo-es-mx') ?? cat.find((v) => v.id === 'piper:es_MX-claude-high') ?? cat.find((v) => v.locale.startsWith('es') && v.provider === 'piper') ?? cat.find((v) => v.id === 'Paulina'))
      : cat.find((v) => v.id === 'Samantha');
  return pick?.id ?? cat[0]?.id ?? 'Paulina';
}

export async function narrateScenes(
  scenes: Array<{ id: string; narration: string; onScreenText?: string; emphasis?: string | null; voiceTake?: number }>,
  o: NarrateOptions,
): Promise<SceneNarration[]> {
  const style = o.style ?? DEFAULT_VOICE_STYLE;
  const segments = analyzeNarration({ scenes, style, language: o.language });
  const provider = providerFor(o.voice);
  const ctx = {
    voice: o.voice,
    speed: o.speed,
    style,
    language: o.language,
    onProgress: (d: number, t: number) => o.onProgress?.(d / t, `Voz (${provider.name}): frase ${d}/${t}`),
  };
  if (provider.prefetch) await provider.prefetch(segments, ctx);
  const out: SceneNarration[] = [];
  for (const [i, sc] of scenes.entries()) {
    o.onProgress?.(i / scenes.length, `Voz: escena ${i + 1}/${scenes.length}`);
    const segs = segments.filter((s) => s.sceneId === sc.id);
    if (!segs.length) throw new Error(`La escena ${sc.id} no tiene narración`);
    const r = await provider.render(segs, ctx);
    let samples: Float32Array;
    if (r.pausesIncluded) {
      // El motor ya trae las pausas (SSML): se procesa como una sola toma, respetando las pausas planificadas
      const maxPause = Math.max(420, ...segs.map((s) => s.pauseAfterMs + 80));
      samples = processVoiceSegment(r.parts[0]!, FS, { maxInnerSilenceMs: maxPause, light: provider.capabilities.post === 'light' });
    } else {
      const parts: Float32Array[] = [];
      r.parts.forEach((p, k) => {
        parts.push(trimEdges(processVoiceSegment(p, FS, { light: provider.capabilities.post === 'light' })));
        if (k < r.parts.length - 1) parts.push(silence(segs[k]!.pauseAfterMs, FS));
      });
      samples = concat(parts);
    }
    out.push({ sceneId: sc.id, samples, sampleRate: FS, durationSec: samples.length / FS, gapAfterSec: segs[segs.length - 1]!.pauseAfterMs / 1000, segments: segs });
  }
  return out;
}

/** Recorta silencio en los extremos de una frase (umbral −45 dBFS, 30 ms de margen). */
export function trimEdges(x: Float32Array, thresholdDb = -45): Float32Array {
  const thr = 10 ** (thresholdDb / 20);
  let a = 0;
  while (a < x.length && Math.abs(x[a]!) < thr) a++;
  let b = x.length - 1;
  while (b > a && Math.abs(x[b]!) < thr) b--;
  const pad = Math.round(0.03 * FS);
  return x.slice(Math.max(0, a - pad), Math.min(x.length, b + pad));
}

/** Estimación de coste (USD) de narrar un texto con una voz de pago (null si es gratis). */
export function estimateCost(voice: string, text: string, wordsPerSec = 2.6): number | null {
  const p = providerFor(voice);
  if (!p.estimateCost) return null;
  const words = text.split(/\s+/).filter(Boolean).length;
  return p.estimateCost(text.length, words / wordsPerSec);
}

/**
 * Voz de borrador: si la voz final es lenta de generar (Chatterbox), la vista previa y los borradores usan
 * una voz local rápida; la final solo se genera en el render final. Con una voz rápida, es la misma.
 */
export async function draftVoiceFor(finalVoice: string, language: 'es' | 'en'): Promise<string> {
  if (!providerFor(finalVoice).name.startsWith('chatterbox')) return finalVoice;
  const cat = (await voiceCatalog()).filter((v) => v.available && !v.paid && v.provider !== 'chatterbox');
  const pick = language === 'es' ? (cat.find((v) => v.id === 'piper:es_MX-claude-high') ?? cat.find((v) => v.locale.startsWith('es'))) : cat.find((v) => v.locale.startsWith('en'));
  return pick?.id ?? finalVoice;
}
