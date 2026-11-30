/**
 * Métricas objetivas de prosodia para comparar voces (no sustituyen a escuchar, pero detectan
 * la monotonía): tono (F0) por autocorrelación, variación dentro y entre frases, caída final,
 * ritmo de habla y pausas.
 */

export interface SegmentProsody {
  durationSec: number;
  /** Mediana del tono (Hz) en tramos sonoros. */
  f0Hz: number;
  /** Desviación del tono dentro de la frase (semitonos). */
  f0StdSt: number;
  /** Rango del tono p10–p90 (semitonos). */
  f0RangeSt: number;
  /** Pendiente del último 25 % (semitonos): negativa = cae, positiva = sube (preguntas). */
  finalSlopeSt: number;
  voicedRatio: number;
}

export interface ProsodyReport {
  segments: SegmentProsody[];
  /** Variación media dentro de las frases (st). Una lectura plana < 1,5 st. */
  withinStd: number;
  /** Variación del tono medio entre frases (st): diferencia entre frases. */
  betweenStd: number;
  /** Variación de las caídas finales entre frases (st): si todas terminan igual, es baja. */
  endingVariety: number;
  wordsPerSec: number;
  /** 0–100: puntuación de naturalidad prosódica (heurística). */
  liveliness: number;
}

const st = (hz: number, ref: number) => 12 * Math.log2(hz / ref);

/** F0 por autocorrelación normalizada en ventanas de 40 ms (rango 70–400 Hz). */
export function pitchTrack(x: Float32Array, fs: number): number[] {
  // Se trabaja a ~16 kHz para que sea rápido
  const dec = Math.max(1, Math.floor(fs / 16000));
  const sr = fs / dec;
  const y = new Float32Array(Math.floor(x.length / dec));
  for (let i = 0; i < y.length; i++) y[i] = x[i * dec]!;
  const win = Math.round(0.04 * sr);
  const hop = Math.round(0.01 * sr);
  const minLag = Math.floor(sr / 400);
  const maxLag = Math.ceil(sr / 70);
  const out: number[] = [];
  for (let s = 0; s + win + maxLag < y.length; s += hop) {
    let e = 0;
    for (let k = s; k < s + win; k++) e += y[k]! * y[k]!;
    if (e / win < 1e-5) {
      out.push(0);
      continue;
    }
    let best = 0;
    let bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0;
      let e2 = 0;
      for (let k = s; k < s + win; k++) {
        c += y[k]! * y[k + lag]!;
        e2 += y[k + lag]! * y[k + lag]!;
      }
      const r = c / Math.sqrt(e * e2 + 1e-12);
      if (r > best) {
        best = r;
        bestLag = lag;
      }
    }
    out.push(best > 0.55 ? sr / bestLag : 0);
  }
  return out;
}

const pct = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] ?? 0;
};
const std = (v: number[]) => {
  if (v.length < 2) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};

export function segmentProsody(x: Float32Array, fs: number): SegmentProsody {
  const f0 = pitchTrack(x, fs);
  const voiced = f0.filter((v) => v > 0);
  const med = pct(voiced, 0.5) || 120;
  const semis = voiced.map((v) => st(v, med)).filter((v) => Math.abs(v) < 12); // descarta saltos de octava
  const tail = f0.slice(Math.floor(f0.length * 0.75)).filter((v) => v > 0).map((v) => st(v, med));
  const slope = tail.length > 4 ? tail.slice(-3).reduce((a, b) => a + b, 0) / 3 - tail.slice(0, 3).reduce((a, b) => a + b, 0) / 3 : 0;
  return {
    durationSec: x.length / fs,
    f0Hz: Math.round(med),
    f0StdSt: round2(std(semis)),
    f0RangeSt: round2(pct(semis, 0.9) - pct(semis, 0.1)),
    finalSlopeSt: round2(slope),
    voicedRatio: round2(voiced.length / Math.max(1, f0.length)),
  };
}

export function prosodyReport(segments: Array<{ samples: Float32Array; words: number }>, fs: number): ProsodyReport {
  const seg = segments.map((s) => segmentProsody(s.samples, fs));
  const ref = pct(seg.map((s) => s.f0Hz), 0.5) || 120;
  const withinStd = round2(seg.reduce((a, s) => a + s.f0StdSt, 0) / Math.max(1, seg.length));
  const betweenStd = round2(std(seg.map((s) => st(s.f0Hz, ref))));
  const endingVariety = round2(std(seg.map((s) => s.finalSlopeSt)));
  const words = segments.reduce((a, s) => a + s.words, 0);
  const speech = seg.reduce((a, s) => a + s.durationSec, 0);
  // Heurística: habla natural en español ≈ 2–4 st de variación interna, frases distintas entre sí y finales variados
  const liveliness = Math.round(Math.min(100, Math.min(1, withinStd / 3) * 50 + Math.min(1, betweenStd / 1.5) * 25 + Math.min(1, endingVariety / 2) * 25));
  return { segments: seg, withinStd, betweenStd, endingVariety, wordsPerSec: round2(words / Math.max(0.1, speech)), liveliness };
}

const round2 = (v: number) => Math.round(v * 100) / 100;
