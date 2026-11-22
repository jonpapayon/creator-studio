import type { Word } from '../../shared/schemas';
import type { Range } from '../analysis/silence';

/**
 * Alineación temporal por "islas de voz".
 *
 * whisper.cpp da marcas por token que pueden desviarse cientos de ms (sobre todo al
 * inicio de un segmento o junto a pausas). Las pausas reales, en cambio, se miden con
 * precisión por energía. Este paso asigna las palabras, EN ORDEN, a los tramos con voz
 * (islas) mediante programación dinámica, minimizando:
 *   - la desviación respecto a la posición estimada por whisper,
 *   - velocidades de habla imposibles (muchas palabras en una isla diminuta o al revés),
 *   - finales de frase (. ? !) que no coinciden con una pausa.
 * Las islas sin palabras se permiten (respiraciones, muletillas no transcritas).
 * Dentro de cada isla, los tiempos combinan el reparto proporcional a las letras con
 * el espaciado relativo de whisper.
 */

const letters = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '').length;
const weight = (w: Word) => Math.max(2, letters(w.text)) + 2;
const endsSentence = (w: Word) => /[.!?…]["»]?$/.test(w.text);

export interface AlignStats {
  islands: number;
  emptyIslands: number;
  meanShift: number;
}

function placeInIsland(ws: Word[], isl: Range): Array<{ start: number; end: number }> {
  const total = ws.reduce((a, w) => a + weight(w), 0);
  const span = isl.end - isl.start;
  const s0 = ws[0]!.start;
  const e1 = ws[ws.length - 1]!.end;
  const wSpan = Math.max(0.01, e1 - s0);
  let acc = 0;
  return ws.map((w) => {
    const pStart = isl.start + (acc / total) * span;
    acc += weight(w);
    const pEnd = isl.start + (acc / total) * span;
    // Espaciado relativo de whisper mapeado a la isla
    const lStart = isl.start + ((w.start - s0) / wSpan) * span;
    const lEnd = isl.start + ((w.end - s0) / wSpan) * span;
    return { start: 0.5 * pStart + 0.5 * lStart, end: 0.5 * pEnd + 0.5 * lEnd };
  });
}

export function alignToSpeech(words: Word[], speech: Range[], opts: { mergeGap?: number } = {}): { words: Word[]; stats: AlignStats } {
  if (words.length === 0 || speech.length === 0) return { words, stats: { islands: speech.length, emptyIslands: 0, meanShift: 0 } };
  // Islas: tramos de voz, uniendo micro-pausas (< mergeGap) que suelen ser oclusivas dentro de palabras
  const mergeGap = opts.mergeGap ?? 0.12;
  const islands: Range[] = [];
  for (const s of speech) {
    const last = islands[islands.length - 1];
    if (last && s.start - last.end < mergeGap) last.end = s.end;
    else islands.push({ ...s });
  }
  const n = words.length;
  const m = islands.length;
  const mid = words.map((w) => (w.start + w.end) / 2);
  const INF = 1e18;
  // f[k][j]: coste mínimo con las primeras j palabras asignadas a las primeras k islas
  const f = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(INF));
  const back = Array.from({ length: m + 1 }, () => new Int32Array(n + 1).fill(-1));
  f[0]![0] = 0;
  const MAXW = 40; // palabras máximas por isla
  const WINDOW = 4; // s de tolerancia respecto a whisper

  for (let k = 1; k <= m; k++) {
    const isl = islands[k - 1]!;
    const dur = isl.end - isl.start;
    const fk = f[k]!;
    const fp = f[k - 1]!;
    for (let i = 0; i <= n; i++) {
      if (fp[i]! >= INF) continue;
      // Isla vacía (respiración, muletilla, ruido)
      const empty = fp[i]! + 0.25 + Math.min(1.5, 0.6 * dur);
      if (empty < fk[i]!) {
        fk[i] = empty;
        back[k]![i] = i;
      }
      // Asignar palabras i..j-1 a la isla k (solo si la siguiente palabra está cerca en el tiempo)
      if (i < n && (mid[i]! > isl.end + WINDOW || mid[i]! < isl.start - WINDOW - 30)) continue;
      let lettersSum = 0;
      for (let j = i + 1; j <= Math.min(n, i + MAXW); j++) {
        const w = words[j - 1]!;
        if (mid[j - 1]! < isl.start - WINDOW) continue;
        if (mid[j - 1]! > isl.end + WINDOW) break;
        lettersSum += weight(w);
        const ws = words.slice(i, j);
        const placed = placeInIsland(ws, isl);
        let c = 0;
        for (let t = 0; t < ws.length; t++) c += Math.min(3, Math.abs((placed[t]!.start + placed[t]!.end) / 2 - mid[i + t]!));
        // Velocidad de habla (letras ponderadas por segundo); el habla natural ronda 12-20
        const rate = lettersSum / Math.max(0.05, dur);
        if (rate > 28 || rate < 5) c += Math.abs(Math.log(rate / 15)) * 2 * ws.length;
        // Finales de frase dentro de la isla (no al final) suelen indicar mala asignación
        for (let t = 0; t < ws.length - 1; t++) if (endsSentence(ws[t]!)) c += 0.6;
        const total = fp[i]! + c;
        if (total < fk[j]!) {
          fk[j] = total;
          back[k]![j] = i;
        }
      }
    }
  }
  // Mejor final: todas las palabras asignadas, con k libre (islas finales vacías ya están contempladas)
  let bestK = m;
  for (let k = 1; k <= m; k++) if (f[k]![n]! < f[bestK]![n]!) bestK = k;
  if (f[bestK]![n]! >= INF) return { words, stats: { islands: m, emptyIslands: 0, meanShift: 0 } };

  const out = words.map((w) => ({ ...w }));
  let j = n;
  let emptyIslands = 0;
  for (let k = bestK; k >= 1; k--) {
    const i = back[k]![j]!;
    if (i === j) emptyIslands++;
    else {
      const placed = placeInIsland(words.slice(i, j), islands[k - 1]!);
      placed.forEach((p, t) => {
        out[i + t]!.start = p.start;
        out[i + t]!.end = p.end;
      });
    }
    j = i;
  }
  let shift = 0;
  for (let t = 0; t < n; t++) {
    out[t]!.start = Math.round(out[t]!.start * 1000) / 1000;
    out[t]!.end = Math.round(Math.max(out[t]!.end, out[t]!.start + 0.05) * 1000) / 1000;
    shift += Math.abs(out[t]!.start - words[t]!.start);
  }
  return { words: out, stats: { islands: m, emptyIslands, meanShift: Math.round((shift / n) * 1000) / 1000 } };
}
