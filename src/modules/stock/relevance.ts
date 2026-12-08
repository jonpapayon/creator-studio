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
  const excluded = termMatches(desc.split(/[\s,]+/).slice(0, 6).join(' '), concept.exclude ?? []);
  if (excluded.length) return reject(`muestra otra cosa (${excluded.join(', ')})`);
  const matches = termMatches(desc, concept.terms);
  if (matches.length === 0) return reject(`no muestra "${concept.id}" (descripción: "${asset.description.slice(0, 60)}")`);
  if (asset.kind === 'video' && (asset.duration ?? 0) < opts.minDuration) return reject(`duración insuficiente (${asset.duration}s)`);

  // Calidad: escala necesaria para cubrir el área sin ampliar (nunca se usa material que haya que agrandar)
  const coverScale = (f: StockFile, w: number, h: number) => Math.max(w / f.width, h / f.height);
  const MAX_BYTES = 60 * 1024 * 1024; // evita descargas enormes (4K muy largos) en conexiones lentas
  const lighter = (a: StockFile, b: StockFile) => (a.size ?? a.width * a.height) - (b.size ?? b.width * b.height);
  const usable = asset.files.filter((f) => (f.size ?? 0) <= MAX_BYTES);
  // Pantalla completa 1080x1920 (vertical, o 4K horizontal recortado a 9:16 sin ampliar)
  const full = usable.filter((f) => coverScale(f, opts.output.width, opts.output.height) <= 1.04).sort(lighter)[0];
  // Tarjeta editorial: ~900 px de ancho, proporción limitada a 0.75–1.25
  const cardBox = (f: StockFile) => {
    const ratio = Math.min(1.25, Math.max(0.75, f.height / f.width));
    return coverScale(f, 900, 900 * ratio);
  };
  const card = usable.filter((f) => cardBox(f) <= 1.04).sort(lighter)[0];
  const file = (asset.kind === 'video' ? full : undefined) ?? card ?? full ?? null;
  if (!file) return reject('resolución insuficiente para 1080x1920 sin ampliar');
  const layout: 'full' | 'card' = file === full && asset.kind === 'video' ? 'full' : 'card';
  let score = matches.length * 2 + (layout === 'full' ? 2 : 0) + (asset.kind === 'video' ? 1.5 : 0) + (file.height > file.width ? 1 : 0);
  // Tema principal: el término aparece entre las primeras etiquetas/palabras de la descripción
  const head = desc.split(/[\s,]+/).filter(Boolean).slice(0, 4).join(' ');
  if (termMatches(head, concept.terms).length) score += 2;
  score -= Math.min(3, opts.usedBefore * 1.5); // evita repetir constantemente los mismos recursos
  // Señal de calidad del proveedor (descargas): desempata entre recursos igual de pertinentes
  if (asset.popularity) score += Math.min(1.5, Math.log10(1 + asset.popularity.downloads) / 3);
  return { accepted: true, score, file, layout, reason: `coincide con: ${matches.join(', ')}` };
}
