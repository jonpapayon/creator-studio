import type { Transcript } from '../../shared/schemas';
import { norm, similarity, tokenize } from '../editorial/text';

/**
 * Alinea la transcripción con el guion (programación dinámica tipo Needleman-Wunsch)
 * y corrige palabras mal reconocidas cuando el guion ofrece una alternativa muy parecida.
 * La transcripción original se conserva aparte para auditoría.
 */
export function alignWithScript(t: Transcript, scriptText: string): { transcript: Transcript; corrections: number; formatted: number; coverage: number } {
  const words = t.segments.flatMap((s) => s.words);
  const script = tokenize(scriptText.replace(/^#.*$/gm, ' ')).filter((w) => norm(w));
  const n = words.length;
  const m = script.length;
  if (n === 0 || m === 0) return { transcript: t, corrections: 0, formatted: 0, coverage: 0 };
  // Para guiones/transcripciones largas, limitar memoria con una banda alrededor de la diagonal.
  const band = Math.max(60, Math.abs(n - m) + 60);
  const GAP = 0.6;
  const INF = 1e9;
  const cost = new Float32Array((n + 1) * (m + 1)).fill(INF);
  const W = m + 1;
  cost[0] = 0;
  for (let i = 1; i <= n; i++) cost[i * W] = i * GAP;
  for (let j = 1; j <= m; j++) cost[j] = j * GAP;
  const nw = words.map((w) => norm(w.text));
  const ns = script.map(norm);
  for (let i = 1; i <= n; i++) {
    const center = Math.round((i * m) / n);
    const jFrom = Math.max(1, center - band);
    const jTo = Math.min(m, center + band);
    for (let j = jFrom; j <= jTo; j++) {
      const sim = nw[i - 1] === ns[j - 1] ? 1 : similarity(nw[i - 1]!, ns[j - 1]!);
      const sub = cost[(i - 1) * W + j - 1]! + (1 - sim) * 1.2;
      const del = cost[(i - 1) * W + j]! + GAP;
      const ins = cost[i * W + j - 1]! + GAP;
      cost[i * W + j] = Math.min(sub, del, ins);
    }
  }
  // Retroceso
  let i = n;
  let j = m;
  let corrections = 0;
  let matched = 0;
  let formatted = 0;
  while (i > 0 && j > 0) {
    const c = cost[i * W + j]!;
    const sim = nw[i - 1] === ns[j - 1] ? 1 : similarity(nw[i - 1]!, ns[j - 1]!);
    if (Math.abs(c - (cost[(i - 1) * W + j - 1]! + (1 - sim) * 1.2)) < 1e-4) {
      const w = words[i - 1]!;
      if (sim === 1) {
        matched++;
        // Misma palabra: el guion manda en acentos, mayúsculas y puntuación ("como" → "¿Cómo")
        const scriptWord = script[j - 1]!;
        if (scriptWord !== w.text) {
          w.original ??= w.text;
          w.text = scriptWord;
          formatted++;
        }
      }
      else if (sim >= 0.6 && (w.suspect || sim >= 0.75)) {
        w.original = w.text;
        // Conserva puntuación final de la transcripción si el guion no la trae
        const trail = w.text.match(/[.,;:!?…]+$/)?.[0] ?? '';
        const scriptWord = script[j - 1]!;
        w.text = /[.,;:!?…]$/.test(scriptWord) ? scriptWord : scriptWord + trail;
        w.suspect = false;
        corrections++;
        matched++;
      }
      i--;
      j--;
    } else if (Math.abs(c - (cost[(i - 1) * W + j]! + GAP)) < 1e-4) {
      i--;
    } else {
      j--;
    }
  }
  for (const s of t.segments) s.text = s.words.map((w) => w.text).join(' ');
  t.scriptCorrections = corrections;
  t.suspectCount = words.filter((w) => w.suspect).length;
  return { transcript: t, corrections, formatted, coverage: matched / n };
}
