import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../../../shared/env';
import { PATHS } from '../../../shared/paths';
import { writeWav } from '../../audio/wav';
import { runWhisper } from '../../transcription/whisper';

/**
 * Control de pronunciación: transcribe una frase sintetizada con whisper (sin pista, para no sesgarlo) y la
 * compara con el texto que debía decir. Detecta palabras omitidas o mal articuladas (p. ej. «recibiendo
 * expuesta» por «reciben respuesta»). Las cifras se comparan aparte (whisper escribe «100» donde la voz dijo
 * «cien»), y las palabras de una o dos letras no cuentan.
 */
const NUM_WORDS = new Set('cero uno una dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento doscientos trescientos quinientos mil'.split(' '));

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

const content = (w: string) => w.length >= 3 && !NUM_WORDS.has(w) && !/^\d+$/.test(w) && w !== 'y';

export interface PronunciationCheck {
  heard: string;
  /** Palabras del texto (≥3 letras, sin cifras) que whisper no oyó. */
  missing: string[];
  /** 0–1: proporción de palabras de contenido oídas. */
  score: number;
}

export function comparePronunciation(expected: string, heard: string): PronunciationCheck {
  const E = norm(expected).filter(content);
  const H = norm(heard);
  const pool = [...H];
  const missing: string[] = [];
  for (const w of E) {
    // Tolera plurales y flexiones leves (misma raíz de 5 letras y longitud parecida)
    const k = pool.findIndex((h) => h === w || (h.slice(0, 5) === w.slice(0, 5) && Math.abs(h.length - w.length) <= 1 && w.length >= 6));
    if (k >= 0) pool.splice(k, 1);
    else missing.push(w);
  }
  return { heard, missing, score: E.length ? 1 - missing.length / E.length : 1 };
}

/** Transcribe audio mono 48 kHz con whisper (caché por contenido). */
export async function transcribe(samples: Float32Array, language: 'es' | 'en'): Promise<string> {
  const d3 = new Float32Array(Math.floor(samples.length / 3));
  for (let i = 0; i < d3.length; i++) d3[i] = (samples[3 * i]! + samples[3 * i + 1]! + samples[3 * i + 2]!) / 3;
  const key = crypto.createHash('sha1').update(Buffer.from(d3.buffer, d3.byteOffset, Math.min(d3.byteLength, 300_000))).update(String(d3.length)).digest('hex').slice(0, 20);
  const dir = path.join(PATHS.cache, 'tts-verify');
  fs.mkdirSync(dir, { recursive: true });
  const cacheFile = path.join(dir, `${key}.txt`);
  if (fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, 'utf8');
  const wav = path.join(dir, `${key}.16k.wav`);
  writeWav(wav, { sampleRate: 16000, channels: [d3] });
  try {
    const raw = await runWhisper({ wav, outBase: path.join(dir, `${key}.wh`), model: ENV.whisperModel, language, prompt: '' });
    const text = raw.transcription.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
    fs.writeFileSync(cacheFile, text);
    return text;
  } finally {
    fs.rmSync(wav, { force: true });
    fs.rmSync(path.join(dir, `${key}.wh.json`), { force: true });
  }
}

/** Una toma es aceptable si no falta ninguna palabra de contenido. */
export const acceptable = (c: PronunciationCheck) => c.missing.length === 0;
