import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, run } from '../../../shared/exec';
import { PATHS } from '../../../shared/paths';
import { personaInstruction, type NarrationSegment, type VoiceStyle } from '../../../shared/narration';
import { readWav, toMono } from '../../audio/wav';
import { MacSayVoice, PIPER_BIN, PIPER_MODELS } from '../voice';

/**
 * Proveedores del Natural Voice Engine. Cada uno declara lo que su motor hace de verdad
 * (VoiceCapabilities) y el motor de narración solo le pide eso: nada se simula.
 */
export const FS = 48000;

export interface VoiceCapabilities {
  /** Marca palabras con énfasis real (SSML/prosodia o comandos del motor). */
  emphasis: boolean;
  /** Entiende instrucciones de interpretación en lenguaje natural. */
  instructions: boolean;
  /** Ritmo distinto por frase. */
  perSegmentRate: boolean;
  /** Control de expresividad/emoción del propio modelo. */
  expressiveness: boolean;
  /** Pausas: el motor las genera (SSML) o las inserta el motor de narración entre frases. */
  pauses: 'native' | 'inserted';
  /** Postproducción: completa (EQ + compresión) o ligera (nivel + paso alto) para modelos que ya suenan pulidos. */
  post?: 'full' | 'light';
}

export interface VoiceEntry {
  id: string;
  name: string;
  locale: string;
  provider: string;
  gender: 'male' | 'female' | null;
  /** Calidad orientativa: basic (robótica) · good · high (neural) · premium. */
  quality: 'basic' | 'good' | 'high' | 'premium';
  paid: boolean;
  /** Coste orientativo (texto para la interfaz) si es de pago. */
  cost: string | null;
  /** Tiempo de generación aproximado por cada segundo de audio. */
  speed: string;
  available: boolean;
  reason: string | null;
  capabilities: VoiceCapabilities;
  description: string;
}

export interface RenderContext {
  voice: string;
  speed: number;
  style: VoiceStyle;
  language: 'es' | 'en';
  onProgress?: (done: number, total: number) => void;
}

export interface RenderResult {
  /** Audio mono 48 kHz por frase (o uno solo con pausas incluidas si pausesIncluded). */
  parts: Float32Array[];
  pausesIncluded: boolean;
}

export interface NarrationProvider {
  readonly name: string;
  readonly label: string;
  readonly capabilities: VoiceCapabilities;
  catalog(): Promise<VoiceEntry[]>;
  owns(voice: string): boolean;
  /** Genera de una vez todas las frases que lo necesiten (motores lentos con carga de modelo). */
  prefetch?(segments: NarrationSegment[], ctx: RenderContext): Promise<void>;
  render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult>;
  /** Coste estimado (USD) de narrar estos caracteres/segundos, si es de pago. */
  estimateCost?(chars: number, seconds: number): number;
}

const CACHE = path.join(PATHS.cache, 'tts');
const hash = (v: unknown) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 20);

/** Convierte cualquier audio a PCM mono 48 kHz. */
export async function decode48k(file: string): Promise<Float32Array> {
  const tmp = `${file}.48k.wav`;
  await ffmpeg(['-i', file, '-ac', '1', '-ar', String(FS), '-c:a', 'pcm_s16le', tmp]);
  const x = toMono(readWav(tmp));
  fs.rmSync(tmp, { force: true });
  return x;
}

/** Caché por contenido: genera el archivo una vez y lo decodifica a 48 kHz. */
async function cached(key: string, ext: string, make: (out: string) => Promise<void>): Promise<Float32Array> {
  fs.mkdirSync(CACHE, { recursive: true });
  const final = path.join(CACHE, `${key}.48k.wav`);
  if (fs.existsSync(final)) return toMono(readWav(final));
  const raw = path.join(CACHE, `${key}.raw.${ext}`);
  await make(raw);
  await ffmpeg(['-i', raw, '-ac', '1', '-ar', String(FS), '-c:a', 'pcm_s16le', `${final}.tmp.wav`]);
  fs.renameSync(`${final}.tmp.wav`, final);
  fs.rmSync(raw, { force: true });
  return toMono(readWav(final));
}

/** Divide la frase en sus pausas internas (puntos suspensivos, dos puntos) para insertarlas como silencio. */
export function splitInner(seg: NarrationSegment): Array<{ text: string; pauseMs: number }> {
  if (!seg.innerPauses.length) return [{ text: seg.text, pauseMs: 0 }];
  const out: Array<{ text: string; pauseMs: number }> = [];
  let from = 0;
  for (const p of seg.innerPauses) {
    const t = seg.text.slice(from, p.at).trim();
    if (t) out.push({ text: t, pauseMs: p.ms });
    from = p.at;
  }
  const rest = seg.text.slice(from).trim();
  if (rest) out.push({ text: rest, pauseMs: 0 });
  return out;
}

/* --------------------------------- Piper --------------------------------- */

const PIPER_META: Record<string, { name: string; gender: 'male' | 'female'; quality: VoiceEntry['quality']; description: string }> = {
  'es_MX-ald-medium': { name: 'Aldo · Piper (México)', gender: 'male', quality: 'good', description: 'Hombre, español de México. Rápida y gratuita, pero pronuncia con errores (≈10 % de palabras mal entendidas en las pruebas).' },
  'es_MX-claude-high': { name: 'Claude · Piper (México)', gender: 'female', quality: 'good', description: 'Mujer, español de México. Rápida y gratuita; entonación limitada.' },
};

export class PiperProvider implements NarrationProvider {
  readonly name = 'piper';
  readonly label = 'Piper (local, gratis)';
  readonly capabilities: VoiceCapabilities = { emphasis: false, instructions: false, perSegmentRate: true, expressiveness: true, pauses: 'inserted' };

  owns(voice: string) {
    return voice.startsWith('piper:');
  }

  async catalog(): Promise<VoiceEntry[]> {
    const ok = fs.existsSync(PIPER_BIN);
    const ids = fs.existsSync(PIPER_MODELS) ? fs.readdirSync(PIPER_MODELS).filter((f) => f.endsWith('.onnx')).map((f) => f.replace(/\.onnx$/, '')) : [];
    return ids.map((id) => {
      const m = PIPER_META[id];
      return {
        id: `piper:${id}`,
        name: m?.name ?? `${id} · Piper`,
        locale: id.split('-')[0]!,
        provider: this.name,
        gender: m?.gender ?? null,
        quality: m?.quality ?? 'good',
        paid: false,
        cost: null,
        speed: '≈0,2 s por segundo de audio',
        available: ok,
        reason: ok ? null : 'Ejecuta npm run setup:voice',
        capabilities: this.capabilities,
        description: m?.description ?? 'Voz neural local de Piper.',
      };
    });
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    const id = ctx.voice.replace(/^piper:/, '');
    const model = path.join(PIPER_MODELS, `${id}.onnx`);
    if (!fs.existsSync(model)) throw new Error(`Voz Piper no instalada: ${id}`);
    const ex = ctx.style.expressiveness;
    const parts: Float32Array[] = [];
    for (const seg of segments) {
      const pieces: Float32Array[] = [];
      for (const piece of splitInner(seg)) {
        const lengthScale = round3(1 / (ctx.speed * seg.rate));
        // Más ruido de generación = más variación de entonación y duración (sin pasarse: a partir de ~0.8 se degrada)
        // Cada toma varía ligeramente el ruido de generación: otra interpretación del mismo texto
        const tk = seg.take ?? 0;
        const noise = round3(0.45 + 0.3 * ex + (tk ? ((tk % 5) - 2) * 0.03 : 0));
        const noiseW = round3(0.55 + 0.35 * ex + (tk ? ((tk % 3) - 1) * 0.05 : 0));
        const key = hash(['piper2', id, piece.text, lengthScale, noise, noiseW, tk]);
        const x = await cached(key, 'wav', async (out) => {
          const txt = `${out}.txt`;
          fs.writeFileSync(txt, piece.text);
          try {
            await run(PIPER_BIN, ['-m', model, '-i', txt, '-f', out, '--length-scale', String(lengthScale), '--noise-scale', String(noise), '--noise-w-scale', String(noiseW), '--sentence-silence', '0']);
          } finally {
            fs.rmSync(txt, { force: true });
          }
        });
        pieces.push(x, new Float32Array(Math.round((piece.pauseMs / 1000) * FS)));
      }
      parts.push(concatAll(pieces));
    }
    return { parts, pausesIncluded: false };
  }
}

/* ------------------------------ macOS «say» ------------------------------ */

export class SayProvider implements NarrationProvider {
  readonly name = 'macos-say';
  readonly label = 'macOS (local, gratis)';
  // `say` admite comandos incrustados reales: [[emph +]] y [[slnc ms]]
  readonly capabilities: VoiceCapabilities = { emphasis: true, instructions: false, perSegmentRate: true, expressiveness: false, pauses: 'inserted' };
  private say = new MacSayVoice();

  owns(voice: string) {
    return !voice.includes(':');
  }

  async catalog(): Promise<VoiceEntry[]> {
    if (process.platform !== 'darwin') return [];
    const voices = await this.say.listVoices().catch(() => []);
    const male = new Set(['Eddy', 'Reed', 'Rocko', 'Jorge', 'Juan', 'Diego', 'Carlos', 'Daniel', 'Alex', 'Fred', 'Tom']);
    return voices.map((v) => ({
      id: v.id,
      name: `${v.name} · macOS`,
      locale: v.locale,
      provider: this.name,
      gender: male.has(v.name) ? ('male' as const) : null,
      quality: /premium|enhanced|mejorada/i.test(v.id) ? ('good' as const) : ('basic' as const),
      paid: false,
      cost: null,
      speed: 'instantánea',
      available: true,
      reason: null,
      capabilities: this.capabilities,
      description: 'Voz del sistema. Robótica en sus versiones compactas.',
    }));
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    const parts: Float32Array[] = [];
    for (const seg of segments) {
      let text = seg.text;
      if (ctx.style.expressiveness >= 0.3) for (const w of seg.emphasis) text = text.replace(new RegExp(`(^|[^\\p{L}])(${escapeRe(w)})(?![\\p{L}])`, 'u'), '$1[[emph +]]$2');
      for (const p of [...seg.innerPauses].reverse()) text = `${text.slice(0, p.at)}[[slnc ${p.ms}]] ${text.slice(p.at)}`;
      const clip = await this.say.synthesize(text, { voice: ctx.voice, speed: ctx.speed * seg.rate });
      parts.push(clip.samples);
    }
    return { parts, pausesIncluded: false };
  }
}

/* ------------------------------- Chatterbox ------------------------------- */

export const CHATTERBOX_PY = path.join(PATHS.vendor, 'chatterbox', 'venv', 'bin', 'python');
export const CHATTERBOX_RUNNER = path.join(PATHS.root, 'scripts', 'tts', 'chatterbox_runner.py');
export const VOICE_REFS = path.join(PATHS.root, 'assets', 'voices');

/** Pasos de refinado del audio de Chatterbox (el modelo trae 10; 20 suenan más limpios). */
const CBX_FLOW_STEPS = 20;

const CBX_REFS: Record<string, { name: string; gender: 'male' | 'female'; file: string; description: string }> = {
  'chatterbox:aldo-es-mx': {
    name: 'Aldo · Chatterbox expresiva (México)',
    gender: 'male',
    file: 'aldo-es-mx-b.wav',
    description: 'Hombre adulto mexicano, conversacional y claro. Expresividad moderada (la más limpia en las pruebas); muy lento en CPU.',
  },
};

export class ChatterboxProvider implements NarrationProvider {
  readonly name = 'chatterbox';
  readonly label = 'Chatterbox (local, gratis, lento)';
  // Sin control de ritmo ni de énfasis por palabra; sí expresividad (exaggeration) por frase
  readonly capabilities: VoiceCapabilities = { emphasis: false, instructions: false, perSegmentRate: false, expressiveness: true, pauses: 'inserted', post: 'light' };

  owns(voice: string) {
    return voice.startsWith('chatterbox:');
  }

  static available(): boolean {
    return fs.existsSync(CHATTERBOX_PY) && fs.existsSync(CHATTERBOX_RUNNER);
  }

  async catalog(): Promise<VoiceEntry[]> {
    const ok = ChatterboxProvider.available();
    return Object.entries(CBX_REFS).map(([id, r]) => {
      const ref = fs.existsSync(path.join(VOICE_REFS, r.file));
      return {
        id,
        name: r.name,
        locale: 'es_MX',
        provider: this.name,
        gender: r.gender,
        quality: 'high' as const,
        paid: false,
        cost: null,
        speed: '≈25–30 s por segundo de audio en este Mac (un video de 60 s tarda ~25 min)',
        available: ok && ref,
        reason: !ok ? 'Chatterbox no está instalado (npm run setup:voice -- --chatterbox)' : !ref ? `Falta assets/voices/${r.file}` : null,
        capabilities: this.capabilities,
        description: r.description,
      };
    });
  }

  private item(seg: NarrationSegment, ctx: RenderContext) {
    const ex = ctx.style.expressiveness;
    // exaggeration: emoción del modelo. En las pruebas, valores altos (>0,6) con guía baja arrastran la
    // articulación y suenan a máquina; se mantiene en un rango moderado (0,38–0,52) que varía con el papel
    // de la frase, y la guía queda en 0,5 (valor de entrenamiento del modelo).
    const exaggeration = round3(Math.min(0.52, Math.max(0.38, 0.38 + 0.1 * ex * (0.4 + seg.energy) + 0.04 * ctx.style.intensity)));
    const cfg = 0.5;
    const ref = CBX_REFS[ctx.voice]!;
    const text = seg.text.replace(/…/g, '...');
    const seed = 7 + (seg.take ?? 0) * 101;
    const key = hash(['cbx2', ctx.voice, ref.file, text, exaggeration, cfg, 0.8, seed, CBX_FLOW_STEPS]);
    return { id: key, text, exaggeration, cfg_weight: cfg, temperature: 0.8, seed, ref: path.join(VOICE_REFS, ref.file) };
  }

  async prefetch(segments: NarrationSegment[], ctx: RenderContext): Promise<void> {
    if (!ChatterboxProvider.available()) throw new Error('Chatterbox no está instalado');
    const items = segments.map((s) => this.item(s, ctx));
    const missing = items.filter((it) => !fs.existsSync(path.join(CACHE, `${it.id}.48k.wav`)));
    if (!missing.length) return;
    const outDir = path.join(CACHE, 'cbx-out');
    fs.mkdirSync(outDir, { recursive: true });
    const job = path.join(outDir, `job-${hash(missing.map((m) => m.id))}.json`);
    fs.writeFileSync(job, JSON.stringify({ reference: missing[0]!.ref, language: ctx.language, outDir, flowSteps: CBX_FLOW_STEPS, items: missing.map(({ ref: _r, ...it }) => it) }));
    try {
      await run(CHATTERBOX_PY, [CHATTERBOX_RUNNER, job], {
        onStdoutLine: (l) => {
          const m = /^PROGRESS (\d+)\/(\d+)/.exec(l);
          if (m) ctx.onProgress?.(Number(m[1]), Number(m[2]));
        },
      });
    } finally {
      fs.rmSync(job, { force: true });
    }
    for (const it of missing) {
      const src = path.join(outDir, `${it.id}.wav`);
      if (!fs.existsSync(src)) throw new Error(`Chatterbox no generó la frase «${it.text.slice(0, 40)}…»`);
      await ffmpeg(['-i', src, '-ac', '1', '-ar', String(FS), '-c:a', 'pcm_s16le', path.join(CACHE, `${it.id}.48k.wav`)]);
      fs.rmSync(src, { force: true });
    }
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    await this.prefetch(segments, ctx);
    return { parts: segments.map((s) => toMono(readWav(path.join(CACHE, `${this.item(s, ctx).id}.48k.wav`)))), pausesIncluded: false };
  }
}

/* --------------------------------- Azure --------------------------------- */

const AZURE_VOICES: Array<{ id: string; name: string; gender: 'male' | 'female' }> = [
  { id: 'azure:es-MX-JorgeNeural', name: 'Jorge · Azure (México)', gender: 'male' },
  { id: 'azure:es-MX-DaliaNeural', name: 'Dalia · Azure (México)', gender: 'female' },
];

export class AzureProvider implements NarrationProvider {
  readonly name = 'azure';
  readonly label = 'Azure AI Speech (API, de pago con nivel gratuito)';
  // SSML real: <break>, <prosody> por frase y por palabra destacada
  readonly capabilities: VoiceCapabilities = { emphasis: true, instructions: false, perSegmentRate: true, expressiveness: false, pauses: 'native' };

  owns(voice: string) {
    return voice.startsWith('azure:');
  }

  private creds() {
    const key = process.env.AZURE_SPEECH_KEY?.trim();
    const region = process.env.AZURE_SPEECH_REGION?.trim();
    return key && region ? { key, region } : null;
  }

  estimateCost(chars: number): number {
    return (chars / 1_000_000) * 15;
  }

  async catalog(): Promise<VoiceEntry[]> {
    const ok = Boolean(this.creds());
    return AZURE_VOICES.map((v) => ({
      id: v.id,
      name: v.name,
      locale: 'es_MX',
      provider: this.name,
      gender: v.gender,
      quality: 'premium' as const,
      paid: true,
      cost: 'Nivel gratuito F0: 0,5 M caracteres/mes; después ~US$15 por millón de caracteres (≈US$0,01 por video de 60 s). Precio de referencia: verifica tu plan.',
      speed: '≈0,1 s por segundo de audio (en la nube)',
      available: ok,
      reason: ok ? null : 'Configura AZURE_SPEECH_KEY y AZURE_SPEECH_REGION en .env',
      capabilities: this.capabilities,
      description: 'Voz neural de Microsoft con SSML: pausas, ritmo y énfasis reales por frase.',
    }));
  }

  /** SSML de una escena: ritmo por frase, palabras destacadas con prosodia y pausas por sentido. */
  static ssml(segments: NarrationSegment[], voice: string, speed: number, ex: number): string {
    const name = voice.replace(/^azure:/, '');
    const body = segments
      .map((seg, i) => {
        let t = xml(seg.text).replace(/…|\.\.\./g, '…');
        for (const p of seg.innerPauses) t = t.replace(/(…|:)\s/, `$1<break time="${p.ms}ms"/> `);
        if (ex >= 0.3) {
          for (const w of seg.emphasis) {
            t = t.replace(new RegExp(`(^|[^\\p{L}>])(${escapeRe(xml(w))})(?![\\p{L}])`, 'u'), `$1<prosody pitch="+${Math.round(4 + 6 * ex)}%" volume="+${Math.round(6 + 8 * ex)}%" rate="-${Math.round(3 + 5 * ex)}%">$2</prosody>`);
          }
        }
        const rate = Math.round((speed * seg.rate - 1) * 100);
        const pause = i < segments.length - 1 ? `<break time="${seg.pauseAfterMs}ms"/>` : '';
        return `<prosody rate="${rate >= 0 ? '+' : ''}${rate}%">${t}</prosody>${pause}`;
      })
      .join(' ');
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="es-MX"><voice name="${name}">${body}</voice></speak>`;
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    const c = this.creds();
    if (!c) throw new Error('Azure no está configurado (AZURE_SPEECH_KEY, AZURE_SPEECH_REGION)');
    const body = AzureProvider.ssml(segments, ctx.voice, ctx.speed, ctx.style.expressiveness);
    const x = await cached(hash(['azure1', body, segments[0]?.take ?? 0]), 'wav', async (out) => {
      const res = await fetch(`https://${c.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: { 'Ocp-Apim-Subscription-Key': c.key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'riff-48khz-16bit-mono-pcm', 'User-Agent': 'creator-studio' },
        body,
      });
      if (!res.ok) throw new Error(`Azure TTS: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    });
    return { parts: [x], pausesIncluded: true };
  }
}

/* --------------------------------- OpenAI --------------------------------- */

const OPENAI_VOICES: Array<{ id: string; name: string; gender: 'male' | 'female' }> = [
  { id: 'openai:ash', name: 'Ash · OpenAI', gender: 'male' },
  { id: 'openai:cedar', name: 'Cedar · OpenAI', gender: 'male' },
  { id: 'openai:onyx', name: 'Onyx · OpenAI', gender: 'male' },
  { id: 'openai:echo', name: 'Echo · OpenAI', gender: 'male' },
  { id: 'openai:marin', name: 'Marin · OpenAI', gender: 'female' },
  { id: 'openai:coral', name: 'Coral · OpenAI', gender: 'female' },
];

export class OpenAIProvider implements NarrationProvider {
  readonly name = 'openai';
  readonly label = 'OpenAI gpt-4o-mini-tts (API de pago)';
  // Instrucciones de interpretación por frase; las pausas entre frases las inserta el motor
  readonly capabilities: VoiceCapabilities = { emphasis: false, instructions: true, perSegmentRate: true, expressiveness: true, pauses: 'inserted' };

  owns(voice: string) {
    return voice.startsWith('openai:');
  }

  estimateCost(_chars: number, seconds: number): number {
    return (seconds / 60) * 0.015;
  }

  async catalog(): Promise<VoiceEntry[]> {
    const ok = Boolean(process.env.OPENAI_API_KEY?.trim());
    return OPENAI_VOICES.map((v) => ({
      id: v.id,
      name: v.name,
      locale: 'multi (acento indicado por instrucciones)',
      provider: this.name,
      gender: v.gender,
      quality: 'premium' as const,
      paid: true,
      cost: '≈US$0,015 por minuto de audio (≈US$0,02 por video de 60 s). Precio de referencia: verifica tu cuenta.',
      speed: '≈0,3 s por segundo de audio (en la nube)',
      available: ok,
      reason: ok ? null : 'Configura OPENAI_API_KEY en .env',
      capabilities: this.capabilities,
      description: 'Sigue instrucciones de interpretación por frase (tono, ritmo, intención). El acento mexicano se pide por instrucción.',
    }));
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new Error('OpenAI no está configurado (OPENAI_API_KEY)');
    const voice = ctx.voice.replace(/^openai:/, '');
    const gender = OPENAI_VOICES.find((v) => v.id === ctx.voice)?.gender ?? null;
    const persona = personaInstruction(ctx.language, gender);
    const parts: Float32Array[] = [];
    for (const seg of segments) {
      const instructions = `${persona}\n${seg.instruction}`;
      const speed = round3(Math.max(0.25, Math.min(4, ctx.speed * seg.rate)));
      const x = await cached(hash(['openai1', voice, seg.text, instructions, speed, seg.take ?? 0]), 'wav', async (out) => {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: seg.text, instructions, response_format: 'wav', speed }),
        });
        if (!res.ok) throw new Error(`OpenAI TTS: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
        fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
      });
      parts.push(x);
    }
    return { parts, pausesIncluded: false };
  }
}

/* ------------------------------- utilidades ------------------------------- */

export function concatAll(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function allProviders(): NarrationProvider[] {
  return [new PiperProvider(), new ChatterboxProvider(), new AzureProvider(), new OpenAIProvider(), new SayProvider()];
}
