import { applyBiquad, highShelf, highpass } from './filters';

const dbToLin = (db: number) => Math.pow(10, db / 20);
const linToDb = (v: number) => 20 * Math.log10(Math.max(v, 1e-12));

/** Compresor suave (detector RMS, rodilla blanda). Pensado para voz: 3:1, ataque 10 ms, liberación 120 ms. */
export function compress(
  x: Float32Array,
  fs: number,
  o: { thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; kneeDb: number; makeupDb?: number },
): Float32Array {
  const aA = Math.exp(-1 / ((o.attackMs / 1000) * fs));
  const aR = Math.exp(-1 / ((o.releaseMs / 1000) * fs));
  const rmsCoef = Math.exp(-1 / (0.005 * fs));
  let env = 0;
  let gainDbSmoothed = 0;
  const makeup = o.makeupDb ?? 0;
  const half = o.kneeDb / 2;
  for (let i = 0; i < x.length; i++) {
    const s = x[i]!;
    env = rmsCoef * env + (1 - rmsCoef) * s * s;
    const lvl = linToDb(Math.sqrt(env));
    const over = lvl - o.thresholdDb;
    let gr = 0;
    if (over > half) gr = over * (1 - 1 / o.ratio);
    else if (over > -half) gr = ((over + half) ** 2 / (2 * o.kneeDb)) * (1 - 1 / o.ratio);
    const target = -gr;
    const coef = target < gainDbSmoothed ? aA : aR;
    gainDbSmoothed = coef * gainDbSmoothed + (1 - coef) * target;
    x[i] = s * dbToLin(gainDbSmoothed + makeup);
  }
  return x;
}

/**
 * Limitador de picos con lookahead (5 ms) y sobremuestreo 4x aproximado para
 * estimar picos inter-muestra (true peak). Garantiza |x| <= ceiling.
 */
export function limit(channels: Float32Array[], fs: number, ceilingDb: number, releaseMs = 80): void {
  const ceiling = dbToLin(ceilingDb);
  const n = channels[0]!.length;
  const look = Math.max(1, Math.round(0.005 * fs));
  const rel = Math.exp(-1 / ((releaseMs / 1000) * fs));
  // Pico por muestra (máx. entre canales), con estimación inter-muestra por interpolación cúbica.
  const peak = new Float32Array(n);
  for (const ch of channels) {
    for (let i = 0; i < n; i++) {
      const y0 = ch[Math.max(0, i - 1)]!, y1 = ch[i]!, y2 = ch[Math.min(n - 1, i + 1)]!, y3 = ch[Math.min(n - 1, i + 2)]!;
      let p = Math.abs(y1);
      for (const t of [0.25, 0.5, 0.75]) {
        const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
        const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const c = -0.5 * y0 + 0.5 * y2;
        const v = Math.abs(((a * t + b) * t + c) * t + y1);
        if (v > p) p = v;
      }
      if (p > peak[i]!) peak[i] = p;
    }
  }
  // Ganancia requerida = mínimo en la ventana de lookahead (deque monotónica)
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) req[i] = peak[i]! > ceiling ? ceiling / peak[i]! : 1;
  const gain = new Float32Array(n);
  const dq: number[] = [];
  let head = 0;
  for (let i = 0; i < n + look; i++) {
    if (i < n) {
      while (dq.length > head && req[dq[dq.length - 1]!]! >= req[i]!) dq.pop();
      dq.push(i);
    }
    const j = i - look;
    if (j >= 0) {
      while (dq[head]! < j) head++;
      gain[j] = req[dq[head]!]!;
    }
  }
  // Ataque instantáneo (ya anticipado por el lookahead), liberación suave
  let g = 1;
  for (let i = 0; i < n; i++) {
    const t = gain[i]!;
    g = t < g ? t : rel * g + (1 - rel) * t;
    if (g > t) g = t;
    for (const ch of channels) ch[i] = ch[i]! * g;
  }
}

/** Sonoridad integrada (LUFS) según ITU-R BS.1770-4: ponderación K + compuertas absoluta y relativa. */
export function integratedLoudness(channels: Float32Array[], fs: number): number {
  const block = Math.round(0.4 * fs);
  const step = Math.round(0.1 * fs);
  const weighted = channels.map((ch) => {
    const y = Float32Array.from(ch);
    applyBiquad(y, highShelf(fs, 1681.97, 4.0, 1)); // etapa 1: pre-filtro (cabeza)
    applyBiquad(y, highpass(fs, 38.13, 0.5)); // etapa 2: RLB
    return y;
  });
  const n = channels[0]!.length;
  const powers: number[] = [];
  for (let s = 0; s + block <= n; s += step) {
    let sum = 0;
    for (const y of weighted) {
      let acc = 0;
      for (let i = s; i < s + block; i++) acc += y[i]! * y[i]!;
      sum += acc / block;
    }
    powers.push(sum);
  }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p + 1e-15);
  const abs = powers.filter((p) => lufs(p) > -70);
  if (abs.length === 0) return -70;
  const meanAbs = abs.reduce((a, b) => a + b, 0) / abs.length;
  const relGate = lufs(meanAbs) - 10;
  const rel = abs.filter((p) => lufs(p) > relGate);
  const mean = rel.reduce((a, b) => a + b, 0) / Math.max(1, rel.length);
  return lufs(mean);
}

export function samplePeakDb(channels: Float32Array[]): number {
  let p = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]!));
  return linToDb(p);
}

export function applyGainDb(channels: Float32Array[], db: number): void {
  const g = dbToLin(db);
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] = ch[i]! * g;
}

export { dbToLin, linToDb };
