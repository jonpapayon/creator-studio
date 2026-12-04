import type { StyleSystem } from '../../shared/director-styles';

/**
 * Banda sonora sintetizada por estilo (sin archivos, sin licencias de terceros: el audio se genera aquí,
 * de forma determinista). Electrónica minimalista para los estilos brutalistas, secuencia digital para
 * Digital Systems, pizzicato luminoso para Explainer y pads lentos para Documentary.
 *
 * Arreglo: intro (pad + hi-hat filtrado), cuerpo completo, respiración en los cambios de sección
 * (escenas en negativo) y resolución en la tónica en la última escena.
 */
export interface SynthOptions {
  durationSec: number;
  sampleRate: number;
  sound: StyleSystem['sound'];
  /** Inicio de cada escena (s): el arreglo cambia en las fronteras. */
  sceneStarts: number[];
  /** Escenas en negativo (índices): sección «solución» con más energía. */
  inverted: boolean[];
  /** Instantes (s) en que cambia el motivo persistente: toque tonal corto. */
  motifChanges?: number[];
  seed?: number;
}

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };
/** Progresiones en grados de la escala (0 = tónica), un acorde cada 2 compases. */
const PROGRESSIONS = { major: [0, 4, 5, 3], minor: [0, 5, 2, 6], dorian: [0, 3, 0, 6] };

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export function synthMusic(o: SynthOptions): Float32Array[] {
  const fs = o.sampleRate;
  const n = Math.round(o.durationSec * fs);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const { bpm, root, mode, kit } = o.sound;
  const beat = 60 / bpm;
  const bar = beat * 4;
  const scale = SCALES[mode];
  const prog = PROGRESSIONS[mode];
  let seed = o.seed ?? 20261130;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const lastStart = o.sceneStarts[o.sceneStarts.length - 1] ?? o.durationSec;
  const outroAt = o.sceneStarts.length > 2 ? lastStart : o.durationSec;
  const introEnd = Math.min(bar * 2, o.durationSec * 0.2);
  const degreeAt = (t: number) => prog[Math.floor(t / (bar * 2)) % prog.length]!;
  const chordAt = (t: number) => {
    if (t >= outroAt) return [0, 2, 4].map((d) => noteOf(0, d));
    const d0 = degreeAt(t);
    return [0, 2, 4].map((k) => noteOf(d0, k));
  };
  function noteOf(degree: number, step: number): number {
    const idx = degree + step;
    return root + scale[idx % 7]! + 12 * Math.floor(idx / 7);
  }
  const isInverted = (t: number) => {
    let k = 0;
    while (k + 1 < o.sceneStarts.length && o.sceneStarts[k + 1]! <= t) k++;
    return o.inverted[k] ?? false;
  };
  // Energía por tramo: intro 0.5, cuerpo 0.8, escenas en negativo 1, salida 0.4
  const energy = (t: number) => (t < introEnd ? 0.5 : t >= outroAt ? 0.4 : isInverted(t) ? 1 : 0.8);

  // Dos buses: batería (sin bombeo) y música (con bombeo del sidechain)
  const DL = new Float32Array(n);
  const DR = new Float32Array(n);
  const stereoTo = (bl: Float32Array, br: Float32Array, start: number, len: number, sig: (i: number) => number, gain: number, pan = 0) => {
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const s0 = Math.max(0, Math.round(start * fs));
    for (let i = 0; i < len && s0 + i < n; i++) {
      const v = sig(i);
      bl[s0 + i]! += v * gl;
      br[s0 + i]! += v * gr;
    }
  };
  const stereo = (start: number, len: number, sig: (i: number) => number, gain: number, pan = 0) => stereoTo(L, R, start, len, sig, gain, pan);
  const drum = (start: number, len: number, sig: (i: number) => number, gain: number, pan = 0) => stereoTo(DL, DR, start, len, sig, gain, pan);

  // Envolvente de bombeo (sidechain) para pads y bajo en los kits con bombo
  const pump = new Float32Array(n).fill(1);
  const groove = kit === 'tape' || kit === 'bounce' || kit === 'glitch';
  const drums = kit === 'pulse' || kit === 'grid' || groove;
  const soft = kit === 'ambient' || kit === 'piano' || kit === 'cinematic';

  /* ------------------------------- batería ------------------------------- */
  if (kit === 'pulse' || kit === 'grid') {
    for (let t = 0, k = 0; t < o.durationSec; t += beat / 2, k++) {
      const onBeat = k % 2 === 0;
      const e = energy(t);
      const inOutro = t >= outroAt;
      // Bombo: negras en el cuerpo (no en la intro ni en la salida)
      if (onBeat && t >= introEnd && !inOutro) {
        const len = Math.round(0.32 * fs);
        let ph = 0;
        drum(t, len, (i) => {
          const x = i / fs;
          ph += (2 * Math.PI * (48 + 110 * Math.exp(-x * 28))) / fs;
          return Math.sin(ph) * Math.exp(-x * 9) * 0.9;
        }, 0.8 * e);
        const s0 = Math.round(t * fs);
        for (let i = 0; i < Math.round(0.28 * fs) && s0 + i < n; i++) pump[s0 + i] = Math.min(pump[s0 + i]!, 0.45 + 0.55 * Math.min(1, i / (0.22 * fs)));
      }
      // Hi-hat en contratiempo (filtrado en la intro)
      if (!onBeat && !(inOutro && t > outroAt + bar)) {
        let hp = 0;
        let prev = 0;
        const bright = t < introEnd ? 0.35 : 1;
        drum(t, Math.round(0.05 * fs), (i) => {
          const w = rnd();
          hp = 0.6 * (hp + w - prev);
          prev = w;
          return hp * Math.exp(-(i / fs) * 70) * bright;
        }, 0.16 * e, 0.25);
      }
      // Palmada suave en 2 y 4 en las escenas de más energía
      if (onBeat && k % 4 === 2 && t >= introEnd && !inOutro && e >= 0.8) {
        let lp = 0;
        drum(t, Math.round(0.14 * fs), (i) => {
          lp += 0.35 * (rnd() - lp);
          return lp * Math.exp(-(i / fs) * 30);
        }, 0.32 * e, -0.15);
      }
    }
  }

  /* ------------- batería con swing: cinta lo-fi, bounce (hip hop) y glitch, en rejilla de semicorcheas ------------- */
  if (groove) {
    const six = beat / 4;
    const P = {
      tape: { kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
      bounce: { kick: [0, 6, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 13, 14, 15] },
      glitch: { kick: [0, 3, 8, 11], snare: [4, 12], hat: [] as number[] },
    }[kit as 'tape' | 'bounce' | 'glitch'];
    const swing = kit === 'glitch' ? 0 : six * 0.33;
    for (let t0 = 0, k = 0; t0 < o.durationSec; t0 += six, k++) {
      const pos = k % 16;
      const t = t0 + (pos % 2 === 1 ? swing : 0);
      const e = energy(t0);
      const inOutro = t0 >= outroAt;
      if (t0 < introEnd || (inOutro && t0 > outroAt + bar)) continue;
      if (P.kick.includes(pos) && !inOutro) {
        let ph = 0;
        const deep = kit === 'bounce';
        drum(t, Math.round((deep ? 0.5 : 0.3) * fs), (i) => {
          const x = i / fs;
          ph += (2 * Math.PI * ((deep ? 42 : 52) + 95 * Math.exp(-x * 30))) / fs;
          return Math.sin(ph) * Math.exp(-x * (deep ? 5 : 10));
        }, 0.85 * e);
        const s0 = Math.round(t * fs);
        for (let i = 0; i < Math.round(0.24 * fs) && s0 + i < n; i++) pump[s0 + i] = Math.min(pump[s0 + i]!, 0.55 + 0.45 * Math.min(1, i / (0.2 * fs)));
      }
      if (P.snare.includes(pos)) {
        let lp = 0;
        let ph = 0;
        drum(t, Math.round(0.2 * fs), (i) => {
          const x = i / fs;
          lp += (kit === 'tape' ? 0.25 : 0.5) * (rnd() - lp);
          ph += (2 * Math.PI * 185) / fs;
          return (lp * 0.9 + Math.sin(ph) * 0.4 * Math.exp(-x * 25)) * Math.exp(-x * (kit === 'tape' ? 16 : 22));
        }, 0.42 * e, -0.1);
      }
      const hatHit = kit === 'glitch' ? rnd() > 0.35 : P.hat.includes(pos);
      if (hatHit) {
        let hp = 0;
        let prev = 0;
        let hold = 0;
        drum(t, Math.round(0.04 * fs), (i) => {
          const w = rnd();
          hp = 0.6 * (hp + w - prev);
          prev = w;
          // Glitch: muestreo reducido (bitcrush) en los platillos
          if (kit === 'glitch') hold = i % 6 === 0 ? hp : hold;
          return (kit === 'glitch' ? hold : hp) * Math.exp(-(i / fs) * 80);
        }, (kit === 'tape' ? 0.1 : 0.14) * e * (pos % 4 === 2 ? 1 : 0.7), 0.3);
      }
    }
  }

  /* --------------------------------- bajo --------------------------------- */
  if (groove) {
    // Bajo: senoidal cálida (cinta), 808 largo con caída de tono (bounce) o sierra cortada (glitch)
    const step = kit === 'glitch' ? beat / 4 : kit === 'bounce' ? beat * 1.5 : beat * 2;
    for (let t = introEnd, k = 0; t < Math.min(o.durationSec, outroAt + bar); t += step, k++) {
      if (kit === 'glitch' && rnd() < -0.2) continue;
      const f = midiHz(chordAt(t)[0]! - 24);
      const len = Math.round(Math.min(step, kit === 'bounce' ? 0.9 : step) * 0.95 * fs);
      let ph = 0;
      let lp = 0;
      stereo(t, len, (i) => {
        const x = i / fs;
        const glide = kit === 'bounce' ? 1 + 0.5 * Math.exp(-x * 30) : 1;
        ph = (ph + (f * glide) / fs) % 1;
        const tone = kit === 'glitch' ? 2 * ph - 1 : Math.sin(2 * Math.PI * ph) + 0.15 * Math.sin(4 * Math.PI * ph);
        lp += (kit === 'glitch' ? 0.18 : 0.3) * (tone - lp);
        return lp * Math.min(1, i / 80) * Math.exp(-x * (kit === 'bounce' ? 1.8 : kit === 'glitch' ? 18 : 2.5));
      }, (kit === 'bounce' ? 0.75 : 0.55) * energy(t));
    }
  } else if (kit !== 'ambient' && !soft) {
    const step = kit === 'pluck' ? beat : beat / 2;
    for (let t = introEnd; t < Math.min(o.durationSec, outroAt + bar); t += step) {
      const k = Math.round((t - introEnd) / step);
      if (kit === 'pulse' && k % 2 === 0) continue; // bajo en contratiempo
      const f = midiHz(chordAt(t)[0]! - 24);
      const len = Math.round(step * 0.9 * fs);
      let ph = 0;
      let lp = 0;
      stereo(t, len, (i) => {
        ph = (ph + f / fs) % 1;
        const saw = 2 * ph - 1;
        const env = Math.exp(-(i / fs) * (kit === 'pluck' ? 6 : 10));
        lp += (0.04 + 0.12 * env) * (saw - lp);
        return lp * Math.min(1, i / 60) * (1 - i / len);
      }, 0.55 * energy(t));
    }
  }

  /* ---------------------------------- pad ---------------------------------- */
  {
    const chordLen = bar * 2;
    for (let t = 0; t < o.durationSec; t += chordLen) {
      const notes = chordAt(t + 0.01).map((m) => m - (soft ? 12 : 0));
      const len = Math.round(Math.min(chordLen + 0.6, o.durationSec - t + 0.6) * fs);
      notes.forEach((m, v) => {
        const f = midiHz(m);
        const pan = (v - 1) * 0.55;
        let p1 = 0;
        let p2 = 0;
        let lp = 0;
        const att = (soft ? (kit === 'cinematic' ? 2.2 : 1.2) : 0.4) * fs;
        stereo(t, len, (i) => {
          // Cinta: «wow» lento de la mecánica (afinación que ondula)
          const wow = kit === 'tape' ? 1 + 0.003 * Math.sin((2 * Math.PI * 0.55 * (t * fs + i)) / fs) : 1;
          p1 = (p1 + (f * 1.003 * wow) / fs) % 1;
          p2 = (p2 + (f * 0.997 * wow) / fs) % 1;
          const raw = (2 * p1 - 1 + (2 * p2 - 1)) * 0.5;
          lp += (kit === 'ambient' ? 0.02 : 0.035) * (raw - lp);
          const env = Math.min(1, i / att) * Math.min(1, (len - i) / (0.6 * fs));
          return lp * env;
        }, (kit === 'cinematic' ? 0.42 : kit === 'piano' ? 0.16 : kit === 'ambient' ? 0.34 : 0.2) * (t < introEnd ? 1 : 0.85), pan);
      });
    }
  }

  /* ------------------------- arpegio / pizzicato ------------------------- */
  if (kit === 'pluck' || kit === 'grid' || kit === 'pulse') {
    const step = kit === 'pulse' ? beat / 2 : beat / 4;
    const pattern = kit === 'grid' ? [0, 1, 2, 1, 0, 2, 1, 2] : kit === 'pluck' ? [0, 2, 1, 2] : [0, 2, 1, 0];
    for (let t = introEnd, k = 0; t < outroAt; t += step, k++) {
      if (kit === 'pulse' && k % 4 === 3) continue;
      const chord = chordAt(t);
      const m = chord[pattern[k % pattern.length]!]! + 12;
      const f = midiHz(m);
      const len = Math.round((kit === 'grid' ? 0.12 : 0.28) * fs);
      let ph = 0;
      const pan = k % 2 ? 0.45 : -0.45;
      stereo(t, len, (i) => {
        ph = (ph + f / fs) % 1;
        const x = i / fs;
        const tone = kit === 'grid' ? (ph < 0.5 ? 1 : -1) * 0.5 : Math.sin(2 * Math.PI * ph) + 0.3 * Math.sin(4 * Math.PI * ph);
        return tone * Math.exp(-x * (kit === 'grid' ? 30 : 14));
      }, (kit === 'grid' ? 0.07 : 0.11) * energy(t), pan);
    }
  }

  /* ------------------------- piano (minimal) y piano eléctrico (cinta) ------------------------- */
  if (kit === 'piano' || kit === 'tape') {
    const step = kit === 'piano' ? beat * 2 : bar;
    for (let t = kit === 'piano' ? beat : introEnd, k = 0; t < o.durationSec - 0.8; t += step, k++) {
      const chord = chordAt(t);
      const voicing = kit === 'piano' ? [chord[[0, 2, 1, 2][k % 4]!]! + 12] : chord.map((m) => m + 12);
      voicing.forEach((m, v) => {
        const f = midiHz(m);
        stereo(t + v * 0.012, Math.round((kit === 'piano' ? 3 : 2.2) * fs), (i) => {
          const x = i / fs;
          const trem = kit === 'tape' ? 1 + 0.25 * Math.sin(2 * Math.PI * 4.5 * x) : 1;
          const tone = Math.sin(2 * Math.PI * f * x) + 0.35 * Math.sin(4 * Math.PI * f * x) * Math.exp(-x * 4) + 0.12 * Math.sin(6 * Math.PI * f * x) * Math.exp(-x * 7);
          return tone * Math.exp(-x * (kit === 'piano' ? 1.1 : 1.6)) * Math.min(1, i / 40) * trem;
        }, (kit === 'piano' ? 0.2 : 0.09) * (t >= outroAt ? 0.8 : 1), kit === 'piano' ? (k % 2 ? 0.2 : -0.2) : (v - 1) * 0.4);
      });
    }
  }

  /* ------------------------- melodía de campana (bounce) y arpegio cuadrado (glitch) ------------------------- */
  if (kit === 'bounce' || kit === 'glitch') {
    const step = kit === 'bounce' ? beat / 2 : beat / 4;
    const pattern = [0, 2, 1, 2, 0, 1, 2, 1];
    for (let t = introEnd, k = 0; t < outroAt; t += step, k++) {
      if (kit === 'bounce' ? k % 8 === 3 || k % 8 === 7 : rnd() < -0.3) continue;
      const chord = chordAt(t);
      const m = chord[pattern[k % pattern.length]!]! + (kit === 'glitch' && rnd() > 0.6 ? 24 : 12);
      const f = midiHz(m);
      let ph = 0;
      stereo(t, Math.round((kit === 'bounce' ? 0.35 : 0.09) * fs), (i) => {
        const x = i / fs;
        ph = (ph + f / fs) % 1;
        const tone = kit === 'bounce' ? Math.sin(2 * Math.PI * ph) + 0.3 * Math.sin(2 * Math.PI * ph * 3.5) * Math.exp(-x * 20) : ph < 0.5 ? 0.5 : -0.5;
        return tone * Math.exp(-x * (kit === 'bounce' ? 9 : 40));
      }, (kit === 'bounce' ? 0.1 : 0.06) * energy(t), k % 2 ? 0.4 : -0.4);
    }
  }

  /* ------------------------- cinematográfico: golpes graves en las escenas y ostinato en las de más tensión ------------------------- */
  if (kit === 'cinematic') {
    o.sceneStarts.forEach((t, i) => {
      if (i === 0 || i % 2 === 1 || t >= o.durationSec - 0.5) return;
      let lp = 0;
      drum(t, Math.round(1.4 * fs), (j) => {
        const x = j / fs;
        lp += 0.05 * (rnd() - lp);
        return (Math.sin(2 * Math.PI * (52 + 30 * Math.exp(-x * 12)) * x) * Math.exp(-x * 3.5) + lp * 2 * Math.exp(-x * 6)) * Math.min(1, j / 40);
      }, 0.55);
    });
    for (let t = introEnd, k = 0; t < outroAt; t += beat / 2, k++) {
      if (energy(t) < 1) continue;
      const f = midiHz(chordAt(t)[k % 2 ? 0 : 2]! - 12);
      let ph = 0;
      let lp = 0;
      stereo(t, Math.round(beat * 0.45 * fs), (i) => {
        ph = (ph + f / fs) % 1;
        lp += 0.08 * (2 * ph - 1 - lp);
        return lp * Math.exp(-(i / fs) * 6) * Math.min(1, i / 100);
      }, 0.22, k % 2 ? 0.25 : -0.25);
    }
  }

  /* ------------------------- notas lentas (ambient) ------------------------- */
  if (kit === 'ambient') {
    for (let t = beat * 2, k = 0; t < o.durationSec - 1; t += beat * 3, k++) {
      const chord = chordAt(t);
      const m = chord[(k * 2) % 3]! + 12;
      const f = midiHz(m);
      stereo(t, Math.round(2.5 * fs), (i) => {
        const x = i / fs;
        return (Math.sin(2 * Math.PI * f * x) + 0.25 * Math.sin(4 * Math.PI * f * x)) * Math.exp(-x * 1.6) * Math.min(1, i / 200);
      }, 0.12, k % 2 ? 0.3 : -0.3);
    }
  }

  /* --------------- estructura: subida antes de cada giro (escena oscura) y caída --------------- */
  const turns = o.sceneStarts.filter((t, i) => i > 0 && o.inverted[i] && !o.inverted[i - 1] && t > 1.5 && t < outroAt);
  for (const t of turns) {
    const len = Math.round(Math.min(1.4, t - 0.2) * fs);
    let lp = 0;
    // Ruido que se abre y sube hasta el corte; se detiene justo en el giro
    drum(t - len / fs, len, (i) => {
      const x = i / len;
      lp += (0.02 + 0.4 * x * x) * (rnd() - lp);
      return lp * x * x * 2.2;
    }, 0.9);
    if (drums) {
      // Caída: golpe grave en el giro
      let ph = 0;
      drum(t, Math.round(0.6 * fs), (i) => {
        const x = i / fs;
        ph += (2 * Math.PI * (40 + 90 * Math.exp(-x * 20))) / fs;
        return Math.sin(ph) * Math.exp(-x * 5);
      }, 0.7);
    }
  }

  /* ------------------------- toque tonal en los cambios del motivo ------------------------- */
  for (const t of o.motifChanges ?? []) {
    if (t <= 0.2 || t >= o.durationSec - 0.3) continue;
    const chord = chordAt(t);
    [chord[2]! + 24, chord[0]! + 24].forEach((m, k) => {
      const f = midiHz(m);
      stereo(t + k * 0.09, Math.round(0.6 * fs), (i) => {
        const x = i / fs;
        return (Math.sin(2 * Math.PI * f * x) + 0.3 * Math.sin(4 * Math.PI * f * x)) * Math.exp(-x * 7) * Math.min(1, i / 60);
      }, 0.16, k ? -0.3 : 0.3);
    });
  }

  /* ----------------------- golpe final en la última escena ----------------------- */
  if (outroAt < o.durationSec - 0.5 && drums) {
    let lp = 0;
    drum(outroAt, Math.round(1.6 * fs), (i) => {
      lp += 0.08 * (rnd() - lp);
      const x = i / fs;
      return (Math.sin(2 * Math.PI * 55 * x) * Math.exp(-x * 4) * 0.8 + lp * 1.5 * Math.exp(-x * 3)) * Math.min(1, i / 30);
    }, 0.5);
  }

  // Bombeo del sidechain sobre la música y suma de la batería
  for (let i = 0; i < n; i++) {
    const g = drums ? 0.35 + 0.65 * pump[i]! : 1;
    L[i] = L[i]! * g + DL[i]!;
    R[i] = R[i]! * g + DR[i]!;
  }
  // Cinta: filtro paso bajo (cinta gastada) y siseo; glitch: tramos con muestreo reducido
  if (kit === 'tape') {
    let l = 0;
    let r = 0;
    for (let i = 0; i < n; i++) {
      l += 0.22 * (L[i]! - l);
      r += 0.22 * (R[i]! - r);
      const hiss = rnd() * 0.004;
      L[i] = l + hiss;
      R[i] = r + hiss;
    }
  }
  if (kit === 'glitch') {
    const crushLen = Math.round(beat * fs);
    for (let s0 = 0; s0 < n; s0 += crushLen) {
      if (rnd() < 0.45) continue;
      let hl = 0;
      let hr = 0;
      for (let i = s0; i < Math.min(n, s0 + crushLen); i++) {
        if ((i - s0) % 8 === 0) {
          hl = Math.round(L[i]! * 24) / 24;
          hr = Math.round(R[i]! * 24) / 24;
        }
        L[i] = hl;
        R[i] = hr;
      }
    }
  }
  // Retardo ping-pong ligero para dar espacio
  const d = Math.round(beat * 0.75 * fs);
  for (let i = d; i < n; i++) {
    L[i]! += R[i - d]! * 0.18;
    R[i]! += L[i - d]! * 0.18;
  }
  // Normalización de pico a -3 dBFS (la sonoridad final la ajusta mixFinal)
  let peak = 1e-9;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
  const g = 0.7 / peak;
  for (let i = 0; i < n; i++) {
    L[i] = L[i]! * g;
    R[i] = R[i]! * g;
  }
  return [L, R];
}
