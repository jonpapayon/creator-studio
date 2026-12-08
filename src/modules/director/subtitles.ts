import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../../shared/env';
import { PATHS } from '../../shared/paths';
import type { TimedWord } from '../../shared/storyboard';
import { energyProfile } from '../analysis/silence';
import { writeWav } from '../audio/wav';
import { assertWhisperReady, runWhisper, type WhisperRaw } from '../transcription/whisper';
import { buildTranscript } from '../transcription/words';

/**
 * Subtitle Synchronizer — tiempos por palabra de la narración sintetizada.
 * Se transcribe cada clip con whisper.cpp (ya incluido), se refinan los límites con la energía
 * del audio y se corrige el texto con la narración conocida. Si whisper no está disponible o la
 * alineación es pobre, se reparten los tiempos de forma proporcional a la longitud de cada palabra.
 * Resultado en caché por clip.
 */
export async function syncWords(params: {
  samples: Float32Array;
  sampleRate: number;
  narration: string;
  language: 'es' | 'en';
}): Promise<{ words: TimedWord[]; method: 'whisper' | 'proportional' }> {
  const { samples, sampleRate, narration } = params;
  const dur = samples.length / sampleRate;
  const key = crypto.createHash('sha1').update(narration).update(Buffer.from(samples.buffer, samples.byteOffset, Math.min(samples.byteLength, 400_000))).update(String(samples.length)).digest('hex').slice(0, 20);
  const dir = path.join(PATHS.cache, 'tts-words');
  const cacheFile = path.join(dir, `${key}.json`);
  if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));

  let result: { words: TimedWord[]; method: 'whisper' | 'proportional' } = { words: proportionalWords(narration, 0, dur), method: 'proportional' };
  try {
    const model = ENV.whisperModel;
    assertWhisperReady(model);
    fs.mkdirSync(dir, { recursive: true });
    const wav16 = path.join(dir, `${key}.16k.wav`);
    const x16 = downsample3(samples);
    writeWav(wav16, { sampleRate: 16000, channels: [x16] });
    // Con el guion como pista whisper suele afinar, pero a veces alucina (p. ej. «No.»): si no alinea, se reintenta sin pista
    for (const prompt of [narration, '']) {
      const raw = await runWhisper({ wav: wav16, outBase: path.join(dir, `${key}.whisper`), model, language: params.language, prompt });
      // Con pista, whisper a veces devuelve tiempos imposibles (un segmento de 30 s en un clip de 4 s): el texto sale
      // bien pero los tiempos se desplazan y los subtítulos llegan tarde. Ese intento se descarta.
      if (whisperOverruns(raw, dur)) continue;
      const t = buildTranscript(raw, model, dur, energyProfile(x16, 16000, -35));
      const retimed = retimeToText(narration, t.segments.flatMap((s) => s.words));
      if (retimed) {
        result = { words: retimed, method: 'whisper' };
        break;
      }
    }
    for (const f of [wav16, path.join(dir, `${key}.whisper.json`)]) fs.rmSync(f, { force: true });
  } catch {
    // whisper no disponible o fallo pasajero: reparto proporcional, sin guardarlo en caché (se reintentará)
    return result;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(result));
  return result;
}

/** true si algún segmento o palabra de whisper termina después del final del clip (tiempos no fiables). */
export function whisperOverruns(raw: WhisperRaw, durSec: number, slackSec = 0.3): boolean {
  const limit = (durSec + slackSec) * 1000;
  return raw.transcription.some((seg) => seg.offsets.to > limit || seg.tokens.some((t) => !t.text.startsWith('[_') && t.offsets.to > limit));
}

const normChars = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Traslada los tiempos de lo que whisper oyó al texto exacto de la narración (que conocemos):
 * se proyectan las posiciones de carácter de cada palabra de la narración sobre la línea de
 * caracteres reconocidos, interpolando tiempos. El texto mostrado es siempre el de la narración
 * (nunca un error de reconocimiento). Devuelve null si lo reconocido se parece poco al texto.
 */
export function retimeToText(narration: string, heard: Array<{ text: string; start: number; end: number }>): TimedWord[] | null {
  const tokens = narration.split(/\s+/).filter(Boolean);
  const hw = heard.map((w) => ({ ...w, n: normChars(w.text) })).filter((w) => w.n.length > 0 && w.end > w.start);
  const nTotal = tokens.reduce((a, w) => a + normChars(w).length, 0);
  const hTotal = hw.reduce((a, w) => a + w.n.length, 0);
  if (!hw.length || !nTotal || hTotal / nTotal < 0.7 || hTotal / nTotal > 1.4) return null;
  // Línea de caracteres reconocidos → tiempo
  const timeAt = (pos: number): number => {
    let acc = 0;
    for (const w of hw) {
      if (pos <= acc + w.n.length) return w.start + ((pos - acc) / w.n.length) * (w.end - w.start);
      acc += w.n.length;
    }
    return hw[hw.length - 1]!.end;
  };
  const scale = hTotal / nTotal;
  let pos = 0;
  return tokens.map((tok) => {
    const len = normChars(tok).length;
    const start = timeAt(pos * scale);
    const end = timeAt((pos + Math.max(len, 0.5)) * scale);
    pos += len;
    return { text: tok, start: round3(start), end: round3(Math.max(end, start + 0.06)) };
  });
}

/** Reparte el intervalo [start, end] entre las palabras según su longitud (las pausas de puntuación pesan más). */
export function proportionalWords(text: string, start: number, end: number): TimedWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const weight = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 2 + (/[.,;:!?]$/.test(w) ? 3 : 0);
  const total = tokens.reduce((a, w) => a + weight(w), 0) || 1;
  let t = start;
  return tokens.map((w) => {
    const d = ((end - start) * weight(w)) / total;
    const word = { text: w, start: round3(t), end: round3(t + d * 0.92) };
    t += d;
    return word;
  });
}

function downsample3(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / 3));
  for (let i = 0; i < out.length; i++) out[i] = (x[3 * i]! + x[3 * i + 1]! + x[3 * i + 2]!) / 3;
  return out;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
