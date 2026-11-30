/**
 * Postproducción de voz (PCM mono). Cadena discreta pensada para que la voz suene a locución
 * bien grabada, no «procesada»:
 *   1. paso alto 75 Hz (retumbe y golpes de micro)
 *   2. EQ ligera: −1,5 dB en 280 Hz (embarre) y +1,5 dB en 3,2 kHz (presencia)
 *   3. compresión moderada (2:1, ataque 12 ms, liberación 160 ms, rodilla suave)
 * Además: nivelación entre frases (misma sonoridad de habla), recorte de silencios internos
 * excesivos y fundidos de 4 ms en los bordes para que no haya clics al unir frases.
 * La sonoridad final (−14 LUFS) y el limitador de picos los aplica la mezcla (mixFinal).
 */

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function highpass(f: number, fs: number, q = 0.707): Biquad {
  const w = (2 * Math.PI * f) / fs;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al;
  return { b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}

function peaking(f: number, fs: number, db: number, q = 1): Biquad {
  const A = 10 ** (db / 40);
  const w = (2 * Math.PI * f) / fs;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al / A;
  return { b0: (1 + al * A) / a0, b1: (-2 * c) / a0, b2: (1 - al * A) / a0, a1: (-2 * c) / a0, a2: (1 - al / A) / a0 };
}

function applyBiquad(x: Float32Array, k: Biquad): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]!;
    const y0 = k.b0 * x0 + k.b1 * x1 + k.b2 * x2 - k.a1 * y1 - k.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

/** Nivel RMS (dBFS) de los tramos con voz (ventanas de 20 ms por encima de −45 dBFS). */
export function speechRmsDb(x: Float32Array, fs: number): number {
  const win = Math.round(0.02 * fs);
  let sum = 0;
  let count = 0;
  for (let i = 0; i + win <= x.length; i += win) {
    let e = 0;
    for (let k = i; k < i + win; k++) e += x[k]! * x[k]!;
    const rms = Math.sqrt(e / win);
    if (rms > 0.0056) {
      sum += e;
      count += win;
    }
  }
  return count ? 10 * Math.log10(sum / count + 1e-12) : -120;
}

/** Ajusta la ganancia para que el habla quede a `targetDb` RMS. */
export function levelSpeech(x: Float32Array, fs: number, targetDb = -20): Float32Array {
  const db = speechRmsDb(x, fs);
  if (db < -90) return x;
  const g = 10 ** ((targetDb - db) / 20);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i]! * g;
  return out;
}

/** Acorta los silencios internos más largos que `maxMs` (los deja en `maxMs`), sin tocar el habla. */
export function capSilences(x: Float32Array, fs: number, maxMs = 420, thresholdDb = -42): Float32Array {
  const thr = 10 ** (thresholdDb / 20);
  const win = Math.round(0.01 * fs);
  const maxWin = Math.round(maxMs / 10);
  const loud: boolean[] = [];
  for (let i = 0; i < x.length; i += win) {
    let m = 0;
    for (let k = i; k < Math.min(x.length, i + win); k++) m = Math.max(m, Math.abs(x[k]!));
    loud.push(m > thr);
  }
  const keep: Array<[number, number]> = [];
  let runStart = -1;
  for (let w = 0; w <= loud.length; w++) {
    const quiet = w < loud.length && !loud[w];
    if (quiet && runStart < 0) runStart = w;
    if (!quiet && runStart >= 0) {
      const len = w - runStart;
      if (len > maxWin && runStart > 0 && w < loud.length) {
        // Se conserva la mitad del máximo a cada lado del silencio
        keep.push([runStart * win, (runStart + maxWin / 2) * win], [(w - maxWin / 2) * win, w * win]);
      } else keep.push([runStart * win, w * win]);
      runStart = -1;
    }
    if (!quiet && w < loud.length) keep.push([w * win, (w + 1) * win]);
  }
  const total = keep.reduce((a, [s, e]) => a + Math.max(0, Math.min(e, x.length) - s), 0);
  if (total >= x.length) return x;
  const out = new Float32Array(total);
  let o = 0;
  for (const [s, e] of keep) {
    const seg = x.subarray(s, Math.min(e, x.length));
    out.set(seg, o);
    o += seg.length;
  }
  return out;
}

/** Fundidos cortos en los bordes (evitan clics al unir frases). */
export function edgeFades(x: Float32Array, fs: number, ms = 4): Float32Array {
  const n = Math.min(Math.round((ms / 1000) * fs), Math.floor(x.length / 2));
  for (let i = 0; i < n; i++) {
    const g = i / n;
    x[i] = x[i]! * g;
    x[x.length - 1 - i] = x[x.length - 1 - i]! * g;
  }
  return x;
}

/** Compresor de voz con detector RMS y rodilla suave. */
function compress(x: Float32Array, fs: number, o: { thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; kneeDb: number }): void {
  const att = Math.exp(-1 / ((o.attackMs / 1000) * fs));
  const rel = Math.exp(-1 / ((o.releaseMs / 1000) * fs));
  const rmsCoef = Math.exp(-1 / (0.01 * fs));
  let env = 0;
  let gainDb = 0;
  for (let i = 0; i < x.length; i++) {
    env = rmsCoef * env + (1 - rmsCoef) * x[i]! * x[i]!;
    const lvl = 10 * Math.log10(env + 1e-12);
    const over = lvl - o.thresholdDb;
    let target = 0;
    if (over > o.kneeDb / 2) target = -over * (1 - 1 / o.ratio);
    else if (over > -o.kneeDb / 2) target = (-(1 - 1 / o.ratio) * (over + o.kneeDb / 2) ** 2) / (2 * o.kneeDb);
    const c = target < gainDb ? att : rel;
    gainDb = c * gainDb + (1 - c) * target;
    x[i] = x[i]! * 10 ** (gainDb / 20);
  }
}

export interface VoiceChainOptions {
  /** Silencio interno máximo dentro de una frase (ms). */
  maxInnerSilenceMs?: number;
  /** Ligera: solo silencios, nivel y paso alto (sin EQ ni compresión). */
  light?: boolean;
}

/** Cadena completa para una frase sintetizada (devuelve un buffer nuevo). */
export function processVoiceSegment(input: Float32Array, fs: number, opts: VoiceChainOptions = {}): Float32Array {
  let x = capSilences(input, fs, opts.maxInnerSilenceMs ?? 420);
  x = levelSpeech(x, fs, -20);
  applyBiquad(x, highpass(75, fs));
  if (opts.light) return edgeFades(x, fs);
  applyBiquad(x, peaking(280, fs, -1.5, 1));
  applyBiquad(x, peaking(3200, fs, 1.5, 0.9));
  compress(x, fs, { thresholdDb: -24, ratio: 2, attackMs: 12, releaseMs: 160, kneeDb: 6 });
  x = levelSpeech(x, fs, -20);
  return edgeFades(x, fs);
}

/** Silencio de `ms` milisegundos. */
export function silence(ms: number, fs: number): Float32Array {
  return new Float32Array(Math.max(0, Math.round((ms / 1000) * fs)));
}

export function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
