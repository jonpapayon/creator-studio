import type { CutSegment, EditSettings } from '../../shared/schemas';
import type { Range } from '../analysis/silence';
import { compress, integratedLoudness, applyGainDb, limit, samplePeakDb, dbToLin } from './dsp/dynamics';
import { spectralDenoise } from './dsp/denoise';
import { applyBiquad, highpass, highShelf, peaking } from './dsp/filters';

export interface VoiceStats {
  inputLufs: number;
  outputLufs: number;
  denoised: boolean;
  noiseFrames: number;
}

/**
 * Une los segmentos conservados con micro-fundidos de igual potencia en cada
 * corte (evita clics) y devuelve el audio en la línea de tiempo de salida.
 */
export function assembleSegments(x: Float32Array, fs: number, segments: CutSegment[], crossfadeMs = 12): Float32Array {
  const total = Math.round((segments[segments.length - 1]?.outEnd ?? 0) * fs);
  const out = new Float32Array(total);
  const xf = Math.max(1, Math.round((crossfadeMs / 1000) * fs));
  for (const seg of segments) {
    const s0 = Math.round(seg.srcStart * fs);
    const len = Math.min(Math.round((seg.srcEnd - seg.srcStart) * fs), x.length - s0);
    const o0 = Math.round(seg.outStart * fs);
    for (let i = 0; i < len && o0 + i < total; i++) {
      let g = 1;
      if (i < xf) g = Math.sin((Math.PI / 2) * (i / xf));
      else if (i > len - xf) g = Math.sin((Math.PI / 2) * ((len - i) / xf));
      out[o0 + i]! += x[s0 + i]! * g;
    }
  }
  return out;
}

/** Cadena de voz: reducción de ruido → paso alto → EQ ligera → compresión suave → cortes → sonoridad. */
export function processVoice(
  input: Float32Array,
  fs: number,
  opts: { segments: CutSegment[]; silences: Range[]; settings: EditSettings['audio']; crossfadeMs: number },
): { voice: Float32Array; stats: VoiceStats } {
  let x: Float32Array = Float32Array.from(input);
  const s = opts.settings;
  const inputLufs = integratedLoudness([x], fs);
  let denoised = false;
  let noiseFrames = 0;
  if (s.denoise) {
    const noiseRanges = opts.silences.filter((r) => r.end - r.start >= 0.25).map((r) => ({ start: r.start + 0.05, end: r.end - 0.05 }));
    const r = spectralDenoise(x, fs, noiseRanges, s.denoiseStrengthDb);
    x = r.output;
    denoised = r.applied;
    noiseFrames = r.noiseFrames;
  }
  applyBiquad(x, highpass(fs, 80, 0.707));
  if (s.eq) {
    applyBiquad(x, peaking(fs, 250, -2, 1.0)); // menos "barro"
    applyBiquad(x, peaking(fs, 3500, 2.5, 1.0)); // presencia/inteligibilidad
    applyBiquad(x, highShelf(fs, 10000, 1.5)); // aire
  }
  if (s.compression) {
    // Pre-nivel a -20 LUFS para que el umbral del compresor sea predecible
    const pre = integratedLoudness([x], fs);
    if (Number.isFinite(pre) && pre > -70) applyGainDb([x], -20 - pre);
    compress(x, fs, { thresholdDb: -24, ratio: 3, attackMs: 10, releaseMs: 120, kneeDb: 6 });
  }
  const voice = assembleSegments(x, fs, opts.segments, opts.crossfadeMs);
  const l = integratedLoudness([voice], fs);
  if (Number.isFinite(l) && l > -70) applyGainDb([voice], s.targetLufs - l);
  return { voice, stats: { inputLufs: round1(inputLufs), outputLufs: round1(integratedLoudness([voice], fs)), denoised, noiseFrames } };
}

/**
 * Envolvente de ducking: la música baja cuando hay voz (ataque rápido) y
 * sube suavemente en las pausas (liberación lenta). Devuelve ganancia lineal por muestra.
 */
export function duckingEnvelope(voice: Float32Array, fs: number, underDb: number, gapDb: number): Float32Array {
  const hop = Math.round(0.01 * fs);
  const frames = Math.ceil(voice.length / hop);
  const lvl = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const o = f * hop;
    const end = Math.min(voice.length, o + hop);
    for (let i = o; i < end; i++) sum += voice[i]! * voice[i]!;
    lvl[f] = 10 * Math.log10(sum / Math.max(1, end - o) + 1e-12);
  }
  const sorted = Float32Array.from(lvl).sort();
  const speech = sorted[Math.floor(sorted.length * 0.9)] ?? -20;
  const thr = speech - 22;
  // Voz activa con retención de 250 ms para no "bombear" entre palabras
  const active = new Uint8Array(frames);
  let hold = 0;
  for (let f = 0; f < frames; f++) {
    if (lvl[f]! > thr) hold = 25;
    active[f] = hold > 0 ? 1 : 0;
    if (hold > 0) hold--;
  }
  const env = new Float32Array(voice.length);
  const att = Math.exp(-1 / (0.08 * fs));
  const rel = Math.exp(-1 / (0.6 * fs));
  let g = gapDb;
  for (let i = 0; i < voice.length; i++) {
    const target = active[Math.floor(i / hop)] ? underDb : gapDb;
    const c = target < g ? att : rel;
    g = c * g + (1 - c) * target;
    env[i] = dbToLin(g);
  }
  return env;
}

export interface MixStats {
  voiceLufs: number;
  musicUsed: boolean;
  finalLufs: number;
  finalPeakDb: number;
}

/** Mezcla final estéreo: voz centrada + música con ducking, fades, normalización y limitador. */
export function mixFinal(
  voice: Float32Array,
  fs: number,
  music: Float32Array[] | null,
  opts: { settings: EditSettings['audio']; endFade: number },
): { channels: Float32Array[]; stats: MixStats } {
  const n = voice.length;
  const L = Float32Array.from(voice);
  const R = Float32Array.from(voice);
  const s = opts.settings;
  const voiceLufs = integratedLoudness([voice], fs);
  let musicUsed = false;
  if (music && music.length && music[0]!.length > fs) {
    musicUsed = true;
    // Ajustar la música a la sonoridad de la voz y aplicar ducking relativo
    const mL = music[0]!;
    const mR = music[1] ?? music[0]!;
    const looped = [new Float32Array(n), new Float32Array(n)];
    const len = mL.length;
    const loopXf = Math.min(Math.round(2 * fs), Math.floor(len / 4));
    // Bucle con fundido si la pista es más corta que el video
    let pos = 0;
    while (pos < n) {
      for (let i = 0; i < len && pos + i < n; i++) {
        const fadeIn = pos > 0 && i < loopXf ? i / loopXf : 1;
        const fadeOut = pos + len < n && i > len - loopXf ? (len - i) / loopXf : 1;
        const g = fadeIn * fadeOut;
        looped[0]![pos + i]! += mL[i]! * g;
        looped[1]![pos + i]! += mR[i]! * g;
      }
      pos += len - loopXf;
      if (len - loopXf <= 0) break;
    }
    const ml = integratedLoudness(looped, fs);
    const base = Number.isFinite(ml) && ml > -70 ? voiceLufs - ml : 0;
    const env = duckingEnvelope(voice, fs, s.musicUnderVoiceDb, s.musicGapDb);
    const fi = Math.round(s.fadeIn * fs);
    const fo = Math.round(s.fadeOut * fs);
    const gBase = dbToLin(base);
    for (let i = 0; i < n; i++) {
      let f = 1;
      if (i < fi) f = i / fi;
      if (i > n - fo) f = Math.min(f, (n - i) / fo);
      const g = gBase * env[i]! * f * f;
      L[i]! += looped[0]![i]! * g;
      R[i]! += looped[1]![i]! * g;
    }
  }
  // Cierre: fundido final de todo el audio, acompasado con el fundido de video
  const ef = Math.round(opts.endFade * fs);
  for (let i = Math.max(0, n - ef); i < n; i++) {
    const f = (n - i) / ef;
    L[i] = L[i]! * f;
    R[i] = R[i]! * f;
  }
  const channels = [L, R];
  const lufs = integratedLoudness(channels, fs);
  if (Number.isFinite(lufs) && lufs > -70) applyGainDb(channels, s.targetLufs - lufs);
  limit(channels, fs, s.truePeakDb);
  return {
    channels,
    stats: { voiceLufs: round1(voiceLufs), musicUsed, finalLufs: round1(integratedLoudness(channels, fs)), finalPeakDb: round1(samplePeakDb(channels)) },
  };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
