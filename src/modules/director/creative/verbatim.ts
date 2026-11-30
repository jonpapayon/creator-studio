import type { Script } from './script';

/**
 * Guion literal: cuando el prompt ya trae la narración (bloques «Narración: "…"»), se usa tal cual,
 * sin reescribirla. Cada bloque se divide en frases para que cada idea tenga su propia escena visual.
 */
const LABEL = /(?:narraci[oó]n|narration|voz(?:\s+en\s+off)?|voice[- ]?over|vo|locuci[oó]n)\s*:?\s*/i;
const QUOTED = /["“«]([^"”»]{3,600})["”»]/;

/** Bloques de narración del prompt, en orden. */
export function extractNarration(prompt: string): string[] {
  const out: string[] = [];
  const lines = prompt.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = LABEL.exec(line);
    if (!m || m.index > 12) continue; // la etiqueta debe abrir la línea (admite viñetas y negritas)
    // El texto puede estar en la misma línea o en las siguientes (hasta la primera línea con comillas)
    let rest = line.slice(m.index + m[0].length);
    let j = i;
    while (!QUOTED.test(rest) && j + 1 < lines.length && j - i < 3) rest += ` ${lines[++j]!}`;
    const q = QUOTED.exec(rest);
    if (q) {
      out.push(clean(q[1]!));
      i = j;
    }
  }
  return out;
}

function clean(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\.{3,}|…/g, '…')
    .trim();
}

/** Divide un bloque en frases (respeta los puntos suspensivos dentro de la frase). */
export function splitSentences(block: string): string[] {
  // Fin de frase: . ! ? o … seguidos de mayúscula (los puntos suspensivos ante minúscula no cortan)
  const parts = block.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/);
  const merged: string[] = [];
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    // Fragmentos muy cortos («Sin que tengas que hacerlo.») se unen a la frase anterior si quedan colgando
    const last = merged[merged.length - 1];
    if (last && p.split(/\s+/).length < 4 && last.split(/\s+/).length < 18) merged[merged.length - 1] = `${last} ${p}`;
    else merged.push(p);
  }
  return merged;
}

/** Guion a partir de los bloques: una escena por frase (o por bloque si se pide así). */
export function verbatimScript(blocks: string[], opts: { split: boolean }): Script {
  const split = blocks.flatMap((b) => splitSentences(b));
  // Máximo de 14 escenas: si al dividir se pasa, una escena por bloque
  const sentences = opts.split && split.length <= 14 ? split : blocks;
  return {
    beats: sentences.map((narration, i) => ({
      narration,
      purpose: i === 0 ? 'hook' : i === sentences.length - 1 ? 'payoff' : 'explanation',
    })),
  };
}
