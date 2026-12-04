import type { SfxType } from '../../shared/storyboard';

/**
 * Efectos de sonido sintetizados (sin archivos ni licencias): suaves y cortos para acompañar
 * transiciones y apariciones sin competir con la voz. Deterministas (ruido con semilla fija).
 */
export function synthSfx(type: Exclude<SfxType, 'none'>, fs: number): Float32Array {
  const out = synthRaw(type, fs);
  // Pico máximo -1 dBFS antes de aplicar la ganancia del efecto
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0.89) for (let i = 0; i < out.length; i++) out[i] = (out[i]! * 0.89) / peak;
  return out;
}

function synthRaw(type: Exclude<SfxType, 'none'>, fs: number): Float32Array {
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  if (type === 'whoosh') {
    const n = Math.round(0.42 * fs);
    const out = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // Filtro paso bajo que se abre y se cierra: barrido de aire
      const cutoff = 0.02 + 0.25 * Math.sin(Math.PI * t);
      lp += cutoff * (rnd() - lp);
      const env = Math.sin(Math.PI * Math.min(1, t * 1.3)) ** 2;
      out[i] = lp * env * 0.9;
    }
    return out;
  }
  if (type === 'error') {
    // Alerta de error de interfaz: dos pitidos cortos descendentes (onda cuadrada suavizada), sin estridencia
    const beep = 0.085;
    const gap = 0.045;
    const n = Math.round((beep * 2 + gap) * fs);
    const out = new Float32Array(n);
    let lp = 0;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const second = t >= beep + gap;
      const local = second ? t - beep - gap : t;
      const on = local < beep && (second || t < beep);
      const f = second ? 330 : 440;
      phase = (phase + f / fs) % 1;
      const sq = phase < 0.5 ? 1 : -1;
      lp += 0.18 * ((on ? sq : 0) - lp);
      const env = on ? Math.min(1, local / 0.004) * Math.min(1, (beep - local) / 0.012) : 0;
      out[i] = lp * env * 0.6;
    }
    return out;
  }
  if (type === 'pop') {
    const n = Math.round(0.09 * fs);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      phase += (2 * Math.PI * (950 - 550 * t)) / fs;
      out[i] = Math.sin(phase) * Math.exp(-t * 6) * 0.55;
    }
    return out;
  }
  if (type === 'notify') {
    // Dos notas suaves ascendentes (tipo mensaje entrante), con armónico de campana
    const n = Math.round(0.34 * fs);
    const out = new Float32Array(n);
    const notes = [
      { at: 0, f: 1318.5 },
      { at: 0.09, f: 1975.5 },
    ];
    for (const nt of notes) {
      const s0 = Math.round(nt.at * fs);
      for (let i = 0; s0 + i < n; i++) {
        const t = i / fs;
        out[s0 + i]! += (Math.sin(2 * Math.PI * nt.f * t) + 0.25 * Math.sin(2 * Math.PI * nt.f * 2.76 * t)) * Math.exp(-t * 14) * 0.32 * Math.min(1, i / 40);
      }
    }
    return out;
  }
  if (type === 'click') {
    // Clic de interfaz: transitorio corto con cuerpo grave
    const n = Math.round(0.05 * fs);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      out[i] = (Math.sin((2 * Math.PI * 1800 * i) / fs) * Math.exp(-t * 30) * 0.4 + Math.sin((2 * Math.PI * 320 * i) / fs) * Math.exp(-t * 12) * 0.35) * 0.8;
    }
    return out;
  }
  if (type === 'impact') {
    // Golpe grave con cola de ruido filtrado (cierres y frases contundentes)
    const n = Math.round(0.9 * fs);
    const out = new Float32Array(n);
    let lp = 0;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      ph += (2 * Math.PI * (42 + 80 * Math.exp(-t * 18))) / fs;
      lp += 0.06 * (rnd() - lp);
      out[i] = (Math.sin(ph) * Math.exp(-t * 5) * 0.85 + lp * 2.2 * Math.exp(-t * 6)) * Math.min(1, i / 24);
    }
    return out;
  }
  if (type === 'rise') {
    // Subida de ruido que se abre (antes de una revelación); termina en el punto de corte
    const n = Math.round(0.9 * fs);
    const out = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      lp += (0.01 + 0.3 * t * t) * (rnd() - lp);
      out[i] = lp * t * t * 1.1 * Math.min(1, (n - i) / 200);
    }
    return out;
  }
  // tick
  const n = Math.round(0.03 * fs);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    out[i] = (Math.sin((2 * Math.PI * 2400 * i) / fs) * 0.6 + rnd() * 0.2) * Math.exp(-t * 9) * 0.45;
  }
  return out;
}

/** Desfase del efecto respecto a su momento visual (s): los barridos se anticipan al corte. */
export function sfxLead(type: Exclude<SfxType, 'none'>): number {
  return type === 'whoosh' ? -0.12 : type === 'rise' ? -0.9 : 0;
}

/** Ganancia relativa de cada efecto (dB) sobre el volumen general de efectos. */
export const SFX_TRIM: Record<Exclude<SfxType, 'none'>, number> = { whoosh: -2, pop: 1, tick: 0, notify: 0, click: -1, impact: 1, rise: -3, error: 1 };

/** Suma un efecto en la pista a partir de `atSec`, con ganancia en dB. */
export function addAt(track: Float32Array, clip: Float32Array, atSec: number, fs: number, gainDb: number): void {
  const g = 10 ** (gainDb / 20);
  const start = Math.max(0, Math.round(atSec * fs));
  for (let i = 0; i < clip.length && start + i < track.length; i++) track[start + i]! += clip[i]! * g;
}

/**
 * Carácter del efecto según el estilo: limpio (tal cual), contundente (saturación suave), analógico
 * (cinta: paso bajo, ondulación y ruido de fondo), glitch (muestreo y resolución reducidos) o suave
 * (filtrado y ataque redondeado). Determinista.
 */
export function characterizeSfx(x: Float32Array, character: 'clean' | 'punchy' | 'analog' | 'glitch' | 'soft', fs: number): Float32Array {
  if (character === 'clean') return x;
  const y = new Float32Array(x.length);
  let lp = 0;
  let hold = 0;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    switch (character) {
      case 'punchy':
        y[i] = Math.tanh(v * 2.2) / Math.tanh(2.2);
        break;
      case 'analog': {
        const wow = 1 + 0.004 * Math.sin((2 * Math.PI * 5 * i) / fs);
        lp += 0.28 * wow * (v - lp);
        y[i] = lp + rnd() * 0.003;
        break;
      }
      case 'glitch':
        if (i % 5 === 0) hold = Math.round(v * 16) / 16;
        y[i] = hold;
        break;
      case 'soft':
        lp += 0.16 * (v - lp);
        y[i] = lp * Math.min(1, i / (0.012 * fs));
        break;
    }
  }
  return y;
}
