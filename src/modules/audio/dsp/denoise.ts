/**
 * Reducción de ruido moderada por compuerta espectral (STFT, ventana Hann, 50% solape).
 * El perfil de ruido se estima en los tramos sin voz. La atenuación está limitada
 * (por defecto 10 dB) para no producir artefactos "metálicos" en la voz.
 */

function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k]!, ai = im[i + k]!;
        const br = re[i + k + len / 2]! * cr - im[i + k + len / 2]! * ci;
        const bi = re[i + k + len / 2]! * ci + im[i + k + len / 2]! * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] = re[i]! / n; im[i] = im[i]! / n; }
}

export function spectralDenoise(
  x: Float32Array,
  fs: number,
  noiseRanges: Array<{ start: number; end: number }>,
  maxReductionDb = 10,
): { output: Float32Array; applied: boolean; noiseFrames: number } {
  const N = fs >= 44100 ? 2048 : 1024;
  const hop = N / 2;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); // Hann (suma constante con 50%)
  const bins = N / 2 + 1;
  const re = new Float64Array(N);
  const im = new Float64Array(N);

  // 1) Perfil de ruido: magnitud media en frames que caen dentro de silencios
  const noise = new Float64Array(bins);
  let count = 0;
  for (const r of noiseRanges) {
    for (let s = Math.floor(r.start * fs); s + N <= Math.floor(r.end * fs) && s + N <= x.length; s += hop) {
      for (let i = 0; i < N; i++) { re[i] = x[s + i]! * win[i]!; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) noise[k]! += Math.hypot(re[k]!, im[k]!);
      count++;
    }
  }
  if (count < 8) return { output: x, applied: false, noiseFrames: count };
  for (let k = 0; k < bins; k++) noise[k] = noise[k]! / count;

  // 2) Compuerta espectral con ganancia mínima y suavizado temporal
  const floor = Math.pow(10, -maxReductionDb / 20);
  const out = new Float32Array(x.length);
  const prevGain = new Float64Array(bins).fill(1);
  for (let s = 0; s < x.length; s += hop) {
    for (let i = 0; i < N; i++) { re[i] = (x[s + i] ?? 0) * win[i]!; im[i] = 0; }
    fft(re, im, false);
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(re[k]!, im[k]!);
      const snr = mag / (noise[k]! * 1.8 + 1e-12);
      let g = snr >= 1 ? 1 : Math.max(floor, snr * snr);
      g = 0.6 * prevGain[k]! + 0.4 * g; // suavizado para evitar "ruido musical"
      prevGain[k] = g;
      re[k] = re[k]! * g; im[k] = im[k]! * g;
      if (k > 0 && k < N / 2) { re[N - k] = re[k]!; im[N - k] = -im[k]!; }
    }
    fft(re, im, true);
    for (let i = 0; i < N && s + i < x.length; i++) out[s + i]! += re[i]!;
  }
  return { output: out, applied: true, noiseFrames: count };
}
