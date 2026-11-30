import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, run } from '../../shared/exec';
import { PATHS } from '../../shared/paths';
import { readWav, toMono } from '../audio/wav';

/**
 * Voice Generator — TTS intercambiable.
 * Por defecto usa Piper (voces neuronales locales, gratis y sin conexión) si está instalado
 * (`npm run setup:voice`) y, si no, las voces de macOS (`say`).
 * Cada frase se sintetiza por separado y se guarda en caché por contenido, de modo que
 * editar una escena solo vuelve a sintetizar esa escena.
 */
export interface VoiceClip {
  /** PCM mono 48 kHz, sin silencios en los extremos. */
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  cached: boolean;
}

export interface VoiceInfo {
  id: string;
  name: string;
  /** Código de idioma y región, p. ej. es_MX. */
  locale: string;
}

export interface VoiceProvider {
  readonly name: string;
  defaultVoice(language: 'es' | 'en'): string;
  listVoices(): Promise<VoiceInfo[]>;
  synthesize(text: string, opts: { voice: string; speed: number }): Promise<VoiceClip>;
}

const FS = 48000;
/** Voces de efectos/caricatura de macOS: no aptas para narración. */
const NOVELTY = new Set(['Albert', 'Bad', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Good', 'Jester', 'Junior', 'Kathy', 'Organ', 'Ralph', 'Fred', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox', 'Grandma', 'Grandpa']);

export class MacSayVoice implements VoiceProvider {
  readonly name = 'macos-say';
  private cacheDir = path.join(PATHS.cache, 'tts');

  defaultVoice(language: 'es' | 'en'): string {
    return language === 'es' ? 'Paulina' : 'Samantha';
  }

  private voices: VoiceInfo[] | null = null;

  /** Voces instaladas de español e inglés (sin las voces de efectos de macOS). */
  async listVoices(): Promise<VoiceInfo[]> {
    if (this.voices) return this.voices;
    const { stdout } = await run('say', ['-v', '?']);
    this.voices = stdout
      .split('\n')
      .map((l) => l.match(/^(.+?)\s+([a-z]{2}_[A-Z]{2})\s+#/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => ({ id: m[1]!.trim(), name: m[1]!.trim().replace(/\s*\(.*\)\s*$/, ''), locale: m[2]! }))
      .filter((v) => /^(es|en)_/.test(v.locale) && !NOVELTY.has(v.id.split(' ')[0]!));
    return this.voices;
  }

  async synthesize(text: string, opts: { voice: string; speed: number }): Promise<VoiceClip> {
    const rate = Math.round(175 * opts.speed);
    const key = crypto.createHash('sha1').update(JSON.stringify([this.name, opts.voice, rate, text])).digest('hex').slice(0, 20);
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const wav = path.join(this.cacheDir, `${key}.wav`);
    let cached = true;
    if (!fs.existsSync(wav)) {
      cached = false;
      // `say` escribe WAV PCM 48 kHz directamente (el FFmpeg reducido de Remotion no lee AIFF)
      const tmp = `${wav}.tmp.wav`;
      await run('say', ['-v', opts.voice, '-r', String(rate), '--file-format=WAVE', `--data-format=LEI16@${FS}`, '-o', tmp, '--', text]);
      fs.renameSync(tmp, wav);
    }
    const samples = trimSilence(toMono(readWav(wav)), FS);
    return { samples, sampleRate: FS, durationSec: samples.length / FS, cached };
  }
}

/** Recorta silencios en los extremos (umbral -45 dBFS) dejando 40 ms de margen. */
export function trimSilence(x: Float32Array, fs: number, thresholdDb = -45): Float32Array {
  const thr = 10 ** (thresholdDb / 20);
  const win = Math.round(0.01 * fs);
  const loud = (i: number) => {
    let m = 0;
    for (let k = i; k < Math.min(x.length, i + win); k++) m = Math.max(m, Math.abs(x[k]!));
    return m > thr;
  };
  let a = 0;
  while (a < x.length && !loud(a)) a += win;
  let b = x.length - win;
  while (b > a && !loud(b)) b -= win;
  const pad = Math.round(0.04 * fs);
  return x.slice(Math.max(0, a - pad), Math.min(x.length, b + win + pad));
}

export const PIPER_BIN = path.join(PATHS.vendor, 'piper', 'venv', 'bin', 'piper');
export const PIPER_MODELS = path.join(PATHS.models, 'piper');

/** Nombres legibles de las voces Piper conocidas (el resto se muestra por su archivo). */
const PIPER_NAMES: Record<string, string> = {
  'es_MX-claude-high': 'Claude · neural (México)',
  'es_MX-ald-medium': 'Ald · neural (México)',
};

/**
 * Piper: TTS neuronal local (onnxruntime en CPU). Mucho más natural que `say` y rápido en un Intel.
 * Voces en models/piper/<voz>.onnx (+ .onnx.json); ids «piper:<voz>».
 */
export class PiperVoice implements VoiceProvider {
  readonly name = 'piper';
  private cacheDir = path.join(PATHS.cache, 'tts');

  constructor(private bin = PIPER_BIN, private modelsDir = PIPER_MODELS) {}

  static available(bin = PIPER_BIN, modelsDir = PIPER_MODELS): boolean {
    return fs.existsSync(bin) && fs.existsSync(modelsDir) && fs.readdirSync(modelsDir).some((f) => f.endsWith('.onnx') && fs.existsSync(path.join(modelsDir, `${f}.json`)));
  }

  defaultVoice(language: 'es' | 'en'): string {
    const ids = this.ids();
    const pref = language === 'es' ? ['es_MX-claude-high', 'es_MX-ald-medium'] : [];
    const hit = pref.find((v) => ids.includes(v)) ?? ids.find((v) => v.startsWith(`${language}_`));
    return hit ? `piper:${hit}` : '';
  }

  private ids(): string[] {
    if (!fs.existsSync(this.modelsDir)) return [];
    return fs
      .readdirSync(this.modelsDir)
      .filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(this.modelsDir, `${f}.json`)))
      .map((f) => f.replace(/\.onnx$/, ''))
      .sort();
  }

  async listVoices(): Promise<VoiceInfo[]> {
    return this.ids().map((id) => ({ id: `piper:${id}`, name: PIPER_NAMES[id] ?? `${id} · neural`, locale: id.split('-')[0]! }));
  }

  async synthesize(text: string, opts: { voice: string; speed: number }): Promise<VoiceClip> {
    const id = opts.voice.replace(/^piper:/, '');
    const model = path.join(this.modelsDir, `${id}.onnx`);
    if (!fs.existsSync(model)) throw new Error(`Voz Piper no instalada: ${id} (ejecuta npm run setup:voice)`);
    const lengthScale = Math.round((1 / opts.speed) * 1000) / 1000;
    const key = crypto.createHash('sha1').update(JSON.stringify([this.name, id, lengthScale, text])).digest('hex').slice(0, 20);
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const wav = path.join(this.cacheDir, `${key}.wav`);
    let cached = true;
    if (!fs.existsSync(wav)) {
      cached = false;
      const txt = `${wav}.txt`;
      const raw = `${wav}.raw.wav`;
      // Texto por archivo (sin shell); variación natural moderada y pausas cortas entre frases
      fs.writeFileSync(txt, text.replace(/\s+/g, ' ').trim());
      try {
        await run(this.bin, ['-m', model, '-i', txt, '-f', raw, '--length-scale', String(lengthScale), '--noise-scale', '0.6', '--noise-w-scale', '0.75', '--sentence-silence', '0.18']);
        // Piper produce 22,05 kHz: se remuestrea a 48 kHz mono como el resto de la cadena
        await ffmpeg(['-i', raw, '-ac', '1', '-ar', String(FS), '-c:a', 'pcm_s16le', `${wav}.tmp.wav`]);
        fs.renameSync(`${wav}.tmp.wav`, wav);
      } finally {
        fs.rmSync(txt, { force: true });
        fs.rmSync(raw, { force: true });
      }
    }
    const samples = trimSilence(toMono(readWav(wav)), FS);
    return { samples, sampleRate: FS, durationSec: samples.length / FS, cached };
  }
}

/**
 * Combina varios proveedores: cada voz se dirige al suyo por su id («piper:…» → Piper; el resto → `say`).
 * La voz predeterminada es la del primer proveedor que tenga voz para el idioma.
 */
export class MultiVoice implements VoiceProvider {
  readonly name: string;
  constructor(private providers: VoiceProvider[]) {
    this.name = providers.map((p) => p.name).join('+');
  }
  defaultVoice(language: 'es' | 'en'): string {
    for (const p of this.providers) {
      const v = p.defaultVoice(language);
      if (v) return v;
    }
    return '';
  }
  async listVoices(): Promise<VoiceInfo[]> {
    const all = await Promise.all(this.providers.map((p) => p.listVoices().catch(() => [])));
    return all.flat();
  }
  private route(voice: string): VoiceProvider {
    const piper = this.providers.find((p) => p.name === 'piper');
    if (voice.startsWith('piper:') && piper) return piper;
    return this.providers.find((p) => p.name !== 'piper') ?? this.providers[0]!;
  }
  synthesize(text: string, opts: { voice: string; speed: number }): Promise<VoiceClip> {
    return this.route(opts.voice).synthesize(text, opts);
  }
}

export function createVoiceProvider(): VoiceProvider {
  const name = process.env.DIRECTOR_TTS?.trim() || 'auto';
  const say = () => {
    if (process.platform !== 'darwin') throw new Error('El TTS de macOS (`say`) solo está disponible en macOS. Instala Piper con npm run setup:voice.');
    return new MacSayVoice();
  };
  if (name === 'macos-say') return say();
  if (name === 'piper') {
    if (!PiperVoice.available()) throw new Error('Piper no está instalado: ejecuta npm run setup:voice');
    return new PiperVoice();
  }
  if (name === 'auto') {
    const list: VoiceProvider[] = [];
    if (PiperVoice.available()) list.push(new PiperVoice());
    if (process.platform === 'darwin') list.push(new MacSayVoice());
    if (!list.length) throw new Error('No hay TTS disponible: instala Piper con npm run setup:voice');
    return list.length === 1 ? list[0]! : new MultiVoice(list);
  }
  throw new Error(`Proveedor de voz desconocido: ${name}`);
}
