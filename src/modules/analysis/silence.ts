import { readWav, toMono } from '../audio/wav';

export interface EnergyProfile {
  /** Duración de cada frame de análisis (s). */
  hop: number;
  /** Nivel RMS por frame en dBFS. */
  db: Float32Array;
  noiseFloorDb: number;
  speechLevelDb: number;
  thresholdDb: number;
}

export interface Range {
  start: number;
  end: number;
}

export interface SilenceAnalysis {
  durationSec: number;
  noiseFloorDb: number;
  speechLevelDb: number;
  thresholdDb: number;
  silences: Range[];
  speech: Range[];
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return -120;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))]!;
}

/**
 * Perfil de energía con umbral adaptativo: el umbral de silencio se sitúa
 * relativo al nivel típico de voz (no absoluto), así funciona igual con
 * grabaciones de teléfono silenciosas o con ruido de fondo.
 */
export function energyProfile(samples: Float32Array, sampleRate: number, relativeThresholdDb = -30, hop = 0.01): EnergyProfile {
  const win = Math.max(1, Math.round(sampleRate * hop));
  const frames = Math.floor(samples.length / win);
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const o = f * win;
    for (let i = 0; i < win; i++) {
      const v = samples[o + i]!;
      sum += v * v;
    }
    db[f] = 10 * Math.log10(sum / win + 1e-12);
  }
  const sorted = Float32Array.from(db).sort();
  const noise = percentile(sorted, 0.1);
  const speech = percentile(sorted, 0.9);
  // El umbral nunca queda por debajo del ruido + 6 dB ni por encima de la voz - 10 dB.
  const thr = Math.min(speech - 10, Math.max(noise + 6, speech + relativeThresholdDb));
  return { hop, db, noiseFloorDb: noise, speechLevelDb: speech, thresholdDb: thr };
}

/** Detecta rangos de silencio de al menos `minDuration` segundos con suavizado (histéresis). */
export function detectSilences(profile: EnergyProfile, minDuration = 0.15): { silences: Range[]; speech: Range[] } {
  const { db, hop, thresholdDb } = profile;
  const silences: Range[] = [];
  // Histéresis: hace falta bajar del umbral para entrar en silencio y superarlo +3 dB para salir.
  let inSil = false;
  let start = 0;
  for (let i = 0; i < db.length; i++) {
    const v = db[i]!;
    if (!inSil && v < thresholdDb) {
      inSil = true;
      start = i;
    } else if (inSil && v > thresholdDb + 3) {
      inSil = false;
      if ((i - start) * hop >= minDuration) silences.push({ start: start * hop, end: i * hop });
    }
  }
  if (inSil && (db.length - start) * hop >= minDuration) silences.push({ start: start * hop, end: db.length * hop });
  const total = db.length * hop;
  const speech: Range[] = [];
  let cursor = 0;
  for (const s of silences) {
    if (s.start > cursor) speech.push({ start: cursor, end: s.start });
    cursor = s.end;
  }
  if (cursor < total) speech.push({ start: cursor, end: total });
  return { silences, speech };
}

export function analyzeSilences(wavFile: string, relativeThresholdDb: number): { analysis: SilenceAnalysis; profile: EnergyProfile } {
  const audio = readWav(wavFile);
  const mono = toMono(audio);
  const profile = energyProfile(mono, audio.sampleRate, relativeThresholdDb);
  const { silences, speech } = detectSilences(profile, 0.15);
  return {
    profile,
    analysis: {
      durationSec: mono.length / audio.sampleRate,
      noiseFloorDb: round(profile.noiseFloorDb),
      speechLevelDb: round(profile.speechLevelDb),
      thresholdDb: round(profile.thresholdDb),
      silences: silences.map(r3),
      speech: speech.map(r3),
    },
  };
}

const round = (v: number) => Math.round(v * 10) / 10;
const r3 = (r: Range): Range => ({ start: Math.round(r.start * 1000) / 1000, end: Math.round(r.end * 1000) / 1000 });
