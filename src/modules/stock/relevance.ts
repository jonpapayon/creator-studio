import type { Concept } from '../editorial/lexicon';
import type { StockAsset, StockFile } from './provider';

export interface Evaluation {
  accepted: boolean;
  score: number;
  file: StockFile | null;
  layout: 'full' | 'card';
  reason: string;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Coincidencia de términos con tolerancia a plurales simples (apple/apples). */
export function termMatches(description: string, terms: string[]): string[] {
  const ws = new Set(words(description));
  return terms.filter((t) => {
    const tt = t.toLowerCase();
    return ws.has(tt) || ws.has(tt + 's') || ws.has(tt + 'es') || (tt.endsWith('s') && ws.has(tt.slice(0, -1)));
  });
}

/**
 * Decide si un recurso es apto:
 *  1. Pertinencia: su descripción contiene términos del concepto (nunca se asume).
 *  2. Marca/estética: se descartan recursos aspiracionales de la lista de bloqueo de la marca.
 *  3. Calidad: resolución suficiente para 1080x1920 (pantalla completa) o para tarjeta.
 *  4. Duración suficiente para el segmento.
 */
export function evaluateAsset(
  asset: StockAsset,
  concept: Concept,
  opts: { minDuration: number; blocklist: string[]; usedBefore: number; output: { width: number; height: number } },
): Evaluation {
  const reject = (reason: string): Evaluation => ({ accepted: false, score: 0, file: null, layout: 'full', reason });
  const desc = asset.description.toLowerCase();
  if (!desc) return reject('sin descripción verificable');
  const blocked = opts.blocklist.find((b) => desc.includes(b.replace(/-/g, ' ')));
  if (blocked) return reject(`bloqueado por identidad de marca (${blocked})`);
  const matches = termMatches(desc, concept.terms);
  if (matches.length === 0) return reject(`no muestra "${concept.id}" (descripción: "${asset.description.slice(0, 60)}")`);
  if (asset.kind === 'video' && (asset.duration ?? 0) < opts.minDuration) return reject(`duración insuficiente (${asset.duration}s)`);

  const portrait = (f: StockFile) => f.height > f.width;
  // Pantalla completa: vertical con ancho >= 1080. Se elige el archivo más ligero que cumpla.
  const full = asset.files
    .filter((f) => portrait(f) && f.width >= opts.output.width * 0.98 && f.height >= opts.output.height * 0.98)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  // Tarjeta: el recurso ocupa ~84% del ancho; se aceptan horizontales de alta resolución.
  const card = asset.files
    .filter((f) => Math.min(f.width, f.height) >= 1080)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  const file = full ?? card ?? null;
  if (!file) return reject('resolución insuficiente');
  const layout: 'full' | 'card' = full && asset.kind === 'video' ? 'full' : 'card';
  let score = matches.length * 2 + (full ? 2 : 0) + (asset.kind === 'video' ? 1.5 : 0);
  score -= Math.min(3, opts.usedBefore * 1.5); // evita repetir constantemente los mismos recursos
  return { accepted: true, score, file, layout, reason: `coincide con: ${matches.join(', ')}` };
}
