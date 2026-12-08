import type { QueryFamily } from '../director/visual-brief';
import type { StockAsset } from './provider';
import { hamming } from './visual-signals';

/**
 * Puntuación de candidatos de stock y asignación a escenas con diversidad en todo el video.
 * Cada parte va de 0 a 1; el total, de 0 a 10. El desglose se guarda para explicar la elección.
 */
export interface Judgement {
  /** 0–10: cuánto cuenta lo que la escena necesita (revisión visual). */
  relevance: number;
  /** 0–10: calidad de imagen y composición, y si aguanta el recorte del formato. */
  composition: number;
  reject: boolean;
  note: string;
}

export interface Candidate {
  asset: StockAsset;
  family: QueryFamily | 'base';
  query: string;
  /** Pertinencia por etiquetas (rankRelevant), sin normalizar. */
  tagScore: number;
  /** Fracción de los términos de su búsqueda que aparecen en las etiquetas (0–1). */
  coverage?: number;
  judge?: Judgement;
  hash?: string;
  color?: [number, number, number];
}

export interface ScoreParts {
  relevance: number;
  quality: number;
  composition: number;
  fit: number;
}

export interface Scored extends Candidate {
  score: number;
  parts: ScoreParts;
  why: string;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/**
 * @param maxTag mayor tagScore de la escena (normaliza la pertinencia por etiquetas cuando no hay revisión visual)
 * @param targetAspect ancho/alto del hueco donde irá la imagen
 * @param approach familia que el brief considera mejor para el momento
 */
export function scoreCandidate(c: Candidate, ctx: { maxTag: number; targetAspect: number; approach: QueryFamily | null; minWidth: number }): Scored {
  const a = c.asset;
  // Sin revisión, la cobertura de la búsqueda pesa más que el máximo relativo (que da 100 % al mejor aunque cubra poco)
  const tagRel = (ctx.maxTag > 0 ? clamp(c.tagScore / ctx.maxTag) : 0) * 0.4 + clamp(c.coverage ?? 0.5) * 0.6;
  // Con revisión visual manda lo que se ve; las etiquetas solo desempatan
  const relevance = c.judge ? clamp(c.judge.relevance / 10) * 0.85 + tagRel * 0.15 : tagRel * 0.8;
  const best = a.files.reduce((m, f) => Math.max(m, f.width), 0);
  const pop = a.popularity ? clamp(Math.log10(1 + a.popularity.downloads) / 5) * 0.6 + clamp(a.popularity.likes / Math.max(1, a.popularity.downloads) / 0.05) * 0.4 : 0.4;
  const quality = clamp(best / Math.max(ctx.minWidth, 1280)) * 0.6 + pop * 0.4;
  const composition = c.judge ? clamp(c.judge.composition / 10) : 0.5;
  const aspect = a.width && a.height ? a.width / a.height : ctx.targetAspect;
  const fit = clamp(1 - Math.abs(Math.log(aspect / ctx.targetAspect)) / Math.log(2.5));
  const bonus = ctx.approach && c.family === ctx.approach ? 0.4 : 0;
  // Sin revisión visual no hay juicio de composición: pertinencia por delante y la popularidad solo desempata
  const w = c.judge ? { r: 0.5, q: 0.15, c: 0.2, f: 0.15 } : { r: 0.7, q: 0.08, c: 0.07, f: 0.15 };
  const score = Math.round(((relevance * w.r + quality * w.q + composition * w.c + fit * w.f) * 10 + bonus) * 100) / 100;
  const why = [
    c.judge ? `revisión ${c.judge.relevance}/10${c.judge.note ? ` (${c.judge.note})` : ''}` : `etiquetas ${Math.round(tagRel * 100)} %`,
    `${c.family === 'base' ? 'búsqueda del storyboard' : c.family} «${c.query}»`,
    `${best}px`,
    a.popularity ? `${a.popularity.downloads} descargas` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return { ...c, score, parts: { relevance, quality, composition, fit }, why };
}

/** Penalización por parecido con lo ya elegido en el video (misma foto, misma sesión, mismo autor, mismo color). */
export function similarityPenalty(c: Candidate, chosen: Candidate[]): { penalty: number; reason: string | null } {
  let penalty = 0;
  let reason: string | null = null;
  for (const o of chosen) {
    if (c.hash && o.hash) {
      const d = hamming(c.hash, o.hash);
      if (d <= 10) [penalty, reason] = [penalty + 4, 'casi igual a otra escena'];
      else if (d <= 16) [penalty, reason] = [penalty + 1.5, 'parecida a otra escena'];
    }
    if (c.asset.author === o.asset.author) [penalty, reason] = [penalty + 1, reason ?? 'mismo autor que otra escena'];
    if (c.color && o.color && Math.hypot(c.color[0] - o.color[0], c.color[1] - o.color[1], c.color[2] - o.color[2]) < 28) penalty += 0.4;
  }
  return { penalty, reason };
}

export const MIN_SCORE = 4.5;

/**
 * Asigna un recurso por escena maximizando calidad y variedad: primero las escenas con menos
 * candidatos buenos (las más difíciles de cubrir) y, en cada una, el mejor candidato una vez
 * descontado su parecido con lo ya elegido. Un recurso nunca se usa dos veces.
 */
export function assignDiverse(
  scenes: Array<{ sceneId: string; candidates: Scored[] }>,
  opts: { fixed?: Candidate[]; usedElsewhere?: (c: Candidate) => number } = {},
): Map<string, { pick: Scored; adjusted: number; note: string | null }> {
  const out = new Map<string, { pick: Scored; adjusted: number; note: string | null }>();
  const chosen: Candidate[] = [...(opts.fixed ?? [])];
  const taken = new Set(chosen.map((c) => `${c.asset.provider}:${c.asset.id}`));
  const good = (s: { candidates: Scored[] }) => s.candidates.filter((c) => c.score >= MIN_SCORE && !c.judge?.reject).length;
  for (const s of [...scenes].sort((x, y) => good(x) - good(y))) {
    let best: { pick: Scored; adjusted: number; note: string | null } | null = null;
    for (const c of s.candidates) {
      if (c.judge?.reject || c.score < MIN_SCORE || taken.has(`${c.asset.provider}:${c.asset.id}`)) continue;
      const sim = similarityPenalty(c, chosen);
      const adjusted = c.score - sim.penalty - Math.min(2, (opts.usedElsewhere?.(c) ?? 0) * 0.7);
      if (!best || adjusted > best.adjusted) best = { pick: c, adjusted, note: sim.reason };
    }
    if (best && best.adjusted >= MIN_SCORE - 1) {
      out.set(s.sceneId, best);
      chosen.push(best.pick);
      taken.add(`${best.pick.asset.provider}:${best.pick.asset.id}`);
    }
  }
  return out;
}
