import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { analyzeNarration, DEFAULT_VOICE_STYLE, type NarrationSegment, type SegmentOverride, type VoiceStyle } from '../../../shared/narration';
import type { Pronunciation } from '../../../shared/voice-direction';
import { PATHS } from '../../../shared/paths';
import { ENV } from '../../../shared/env';
import { readWav, toMono, writeWav } from '../../audio/wav';
import { concat, processVoiceSegment, silence } from '../../audio/voice-chain';
import { allProviders, FS, hash, type NarrationProvider, type RenderContext, type VoiceEntry } from './providers';
import { acceptable, comparePronunciation, transcribe, type PronunciationCheck } from './verify';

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
  onInfo?: (message: string) => void;
  pronunciations?: Pronunciation[];
  /** Solo audio ya generado: si falta alguna frase, error (vista previa completa sin gastar). */
  cachedOnly?: boolean;
}

export type NarrationScene = { id: string; narration: string; onScreenText?: string; emphasis?: string | null; voiceTake?: number; voiceSegments?: Array<SegmentOverride | null> };

/* ------------------------- caché de frases procesadas ------------------------- */

/** Audio final de cada frase (síntesis + postproducción + recorte), por contenido. Es lo que entra al video. */
export const SEG_CACHE = path.join(PATHS.cache, 'tts-seg');
const CHAIN_VERSION = 'c1';

export function segmentAudioKey(provider: NarrationProvider, seg: NarrationSegment, ctx: RenderContext): string {
  return hash([CHAIN_VERSION, provider.name, provider.segmentKey(seg, ctx), provider.capabilities.post ?? 'full']);
}
export const segmentAudioFile = (key: string) => path.join(SEG_CACHE, `${key}.wav`);

export function contextFor(o: { voice: string; speed: number; style?: VoiceStyle; language: 'es' | 'en' }, segments: NarrationSegment[]): RenderContext {
  const neighbors = new Map(segments.map((s, i) => [s.index, { prev: segments[i - 1]?.spoken ?? null, next: segments[i + 1]?.spoken ?? null }]));
  return { voice: o.voice, speed: o.speed, style: o.style ?? DEFAULT_VOICE_STYLE, language: o.language, neighbors, onUsage: logUsage };
}

/** Registro local de uso de proveedores de pago (créditos/caracteres realmente enviados). */
export const USAGE_LOG = path.join(PATHS.cache, 'tts-usage.jsonl');
function logUsage(u: { provider: string; voice: string; chars: number; credits: number | null }): void {
  if (u.provider === 'piper' || u.provider === 'chatterbox' || u.provider === 'macos-say') return;
  fs.mkdirSync(path.dirname(USAGE_LOG), { recursive: true });
  fs.appendFileSync(USAGE_LOG, `${JSON.stringify({ at: new Date().toISOString(), ...u })}\n`);
}

export interface SegmentAudio {
  segment: NarrationSegment;
  key: string;
  samples: Float32Array;
  /** Recién sintetizada en esta llamada (false = de caché). */
  fresh: boolean;
}

/**
 * Audio procesado de las frases pedidas: lo que está en caché se lee; lo que falta se sintetiza de una vez
 * (en lote, para motores con carga de modelo) y se guarda. Una frase sin cambios nunca se vuelve a generar.
 */
export async function renderSegments(provider: NarrationProvider, segments: NarrationSegment[], ctx: RenderContext, opts: { cachedOnly?: boolean } = {}): Promise<SegmentAudio[]> {
  fs.mkdirSync(SEG_CACHE, { recursive: true });
  const keys = segments.map((s) => segmentAudioKey(provider, s, ctx));
  const missing = segments.filter((_, i) => !fs.existsSync(segmentAudioFile(keys[i]!)));
  if (missing.length && opts.cachedOnly) throw new Error(`Faltan ${missing.length} frase(s) por generar (${missing.map((m) => `${m.sceneId}·${m.pos + 1}`).join(', ')})`);
  if (missing.length) {
    if (provider.prefetch) await provider.prefetch(missing, ctx);
    const r = await provider.render(missing, ctx);
    missing.forEach((seg, k) => {
      const out = trimEdges(processVoiceSegment(r.parts[k]!, FS, { light: provider.capabilities.post === 'light' }));
      const file = segmentAudioFile(segmentAudioKey(provider, seg, ctx));
      writeWav(`${file}.tmp.wav`, { sampleRate: FS, channels: [out] });
      fs.renameSync(`${file}.tmp.wav`, file);
    });
  }
  const fresh = new Set(missing.map((m) => m.index));
  return segments.map((s, i) => ({ segment: s, key: keys[i]!, samples: toMono(readWav(segmentAudioFile(keys[i]!))), fresh: fresh.has(s.index) }));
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

/** Voz elegida de oído por el usuario (2026-12-01): Nacho, ElevenLabs, acento mexicano. De pago: la generación sigue exigiendo allowPaid. */
export const PREFERRED_ES_VOICE = 'elevenlabs:yfzNQS2e99Cx6312hlQF';

/**
 * Voz por defecto. En español, Nacho (ElevenLabs) si la cuenta está configurada; si no, la mejor gratuita:
 * la masculina expresiva de Chatterbox (natural, pero lenta en CPU) o Piper Claude (clara y rápida).
 * Piper Aldo queda disponible, pero no por defecto: pronuncia peor (≈10 % de palabras mal entendidas por whisper).
 */
export async function defaultVoiceId(language: 'es' | 'en'): Promise<string> {
  const all = await voiceCatalog();
  if (language === 'es' && all.some((v) => v.id === PREFERRED_ES_VOICE && v.available)) return PREFERRED_ES_VOICE;
  const cat = all.filter((v) => v.available && !v.paid);
  const pick =
    language === 'es'
      ? (cat.find((v) => v.id === 'chatterbox:aldo-es-mx') ?? cat.find((v) => v.id === 'piper:es_MX-claude-high') ?? cat.find((v) => v.locale.startsWith('es') && v.provider === 'piper') ?? cat.find((v) => v.id === 'Paulina'))
      : cat.find((v) => v.id === 'Samantha');
  return pick?.id ?? cat[0]?.id ?? 'Paulina';
}

export function analyzeFor(scenes: NarrationScene[], o: { style?: VoiceStyle; language: 'es' | 'en'; pronunciations?: Pronunciation[] }): NarrationSegment[] {
  return analyzeNarration({ scenes, style: o.style ?? DEFAULT_VOICE_STYLE, language: o.language, pronunciations: o.pronunciations });
}

export async function narrateScenes(scenes: NarrationScene[], o: NarrateOptions): Promise<SceneNarration[]> {
  const segments = analyzeFor(scenes, o);
  const provider = providerFor(o.voice);
  const ctx: RenderContext = { ...contextFor(o, segments), onProgress: (d: number, t: number) => o.onProgress?.(d / t, `Voz (${provider.name}): frase ${d}/${t}`) };
  if (!o.cachedOnly && provider.capabilities.verify === 'retake') await verifyPronunciation(provider, segments, ctx, o);
  const audio = await renderSegments(provider, segments, ctx, { cachedOnly: o.cachedOnly });
  const fresh = audio.filter((a) => a.fresh).length;
  if (audio.length) o.onInfo?.(`Voz: ${fresh} frase(s) generadas, ${audio.length - fresh} reutilizadas de la caché`);
  const tempo = Math.max(0.85, Math.min(1.3, o.style?.tempo ?? 1));
  if (tempo !== 1) o.onInfo?.(`Voz: tempo local ×${tempo.toFixed(2)} (postproducción, sin regenerar)`);
  const out: SceneNarration[] = [];
  for (const sc of scenes) {
    const segs = audio.filter((a) => a.segment.sceneId === sc.id);
    if (!segs.length) throw new Error(`La escena ${sc.id} no tiene narración`);
    const parts: Float32Array[] = [];
    segs.forEach((a, k) => {
      parts.push(timeStretch(a.samples, tempo));
      if (k < segs.length - 1) parts.push(silence(a.segment.pauseAfterMs / tempo, FS));
    });
    const samples = concat(parts);
    out.push({ sceneId: sc.id, samples, sampleRate: FS, durationSec: samples.length / FS, gapAfterSec: segs[segs.length - 1]!.segment.pauseAfterMs / 1000 / tempo, segments: segs.map((a) => a.segment) });
  }
  return out;
}

/**
 * Cambia el tempo sin cambiar el tono (atempo de ffmpeg) sobre audio ya generado: acelera una voz de pago
 * sin volver a sintetizarla ni cobrarla. Los tiempos por palabra se calculan después, sobre este audio.
 */
export function timeStretch(x: Float32Array, tempo: number): Float32Array {
  if (Math.abs(tempo - 1) < 0.005 || x.length === 0) return x;
  // El ffmpeg de Remotion no trae los formatos crudos: se pasa por WAV temporales
  const base = path.join(SEG_CACHE, `.tempo-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(SEG_CACHE, { recursive: true });
  writeWav(`${base}.in.wav`, { sampleRate: FS, channels: [x] });
  try {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', `${base}.in.wav`, '-filter:a', `atempo=${tempo.toFixed(3)}`, '-c:a', 'pcm_s16le', `${base}.out.wav`];
    const env = ENV.ffmpegLibDir && ENV.ffmpeg.startsWith(ENV.ffmpegLibDir) ? { ...process.env, DYLD_LIBRARY_PATH: ENV.ffmpegLibDir } : process.env;
    const r = spawnSync(ENV.ffmpeg, args, { env });
    if (r.status !== 0) throw new Error(`No se pudo cambiar el tempo de la voz: ${r.stderr?.toString().slice(0, 300) || r.error?.message}`);
    return toMono(readWav(`${base}.out.wav`));
  } finally {
    fs.rmSync(`${base}.in.wav`, { force: true });
    fs.rmSync(`${base}.out.wav`, { force: true });
  }
}

/** Une las escenas narradas en una sola pista (con las pausas entre escenas) para la vista previa completa. */
export function joinScenes(narr: SceneNarration[]): Float32Array {
  const parts: Float32Array[] = [];
  narr.forEach((n, i) => {
    parts.push(n.samples);
    if (i < narr.length - 1) parts.push(silence(n.gapAfterSec * 1000, FS));
  });
  return concat(parts);
}

/**
 * Control de pronunciación con reintentos: cada frase se transcribe con whisper; si faltan palabras, se genera
 * otra toma (otra semilla) hasta 2 rondas y se elige la mejor. Modifica `segments` para usar la toma elegida.
 */
async function verifyPronunciation(provider: NarrationProvider, segments: NarrationSegment[], ctx: Parameters<NarrationProvider['render']>[1], o: NarrateOptions): Promise<void> {
  const best = new Map<number, { take: number; check: PronunciationCheck }>();
  const checkOne = async (s: NarrationSegment) => {
    const audio = (await provider.render([s], ctx)).parts[0]!;
    const check = comparePronunciation(s.text, await transcribe(audio, o.language));
    const prev = best.get(s.index);
    if (!prev || check.score > prev.check.score) best.set(s.index, { take: s.take, check });
    return check;
  };
  let pending = segments;
  for (let round = 0; round <= 2 && pending.length; round++) {
    const batch = round === 0 ? pending : pending.map((s) => ({ ...s, take: s.take + 1000 * round }));
    if (round > 0) {
      o.onProgress?.(0.5, `Control de pronunciación: repitiendo ${batch.length} frase(s) (ronda ${round})`);
      if (provider.prefetch) await provider.prefetch(batch, ctx);
    }
    const failed: NarrationSegment[] = [];
    for (const [k, s] of batch.entries()) {
      o.onProgress?.(k / batch.length, `Control de pronunciación: frase ${k + 1}/${batch.length}`);
      if (!acceptable(await checkOne(s))) failed.push(segments.find((x) => x.index === s.index)!);
    }
    pending = failed;
  }
  for (const s of segments) s.take = best.get(s.index)?.take ?? s.take;
  const firstOk = [...best.values()].filter((b) => b.take < 1000 && acceptable(b.check)).length;
  const fixed = [...best.values()].filter((b) => b.take >= 1000 && acceptable(b.check)).length;
  const doubtful = segments.filter((s) => !acceptable(best.get(s.index)!.check));
  o.onInfo?.(`Pronunciación: ${firstOk}/${segments.length} frases correctas a la primera, ${fixed} corregidas con otra toma${doubtful.length ? `, ${doubtful.length} con dudas (${doubtful.map((s) => `«${best.get(s.index)!.check.missing.join(', ')}» en ${s.sceneId}`).join('; ')})` : ''}`);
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
export function estimateCost(voice: string, text: string, wordsPerSec = 2.6, style?: VoiceStyle): number | null {
  const p = providerFor(voice);
  if (!p.estimateCost) return null;
  const words = text.split(/\s+/).filter(Boolean).length;
  return p.estimateCost(text.length, words / wordsPerSec, style);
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
