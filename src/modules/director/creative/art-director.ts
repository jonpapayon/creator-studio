import fs from 'node:fs';
import { z } from 'zod';
import { EXTRA_FONTS, FONT_STACKS, STYLES, type StyleSystem } from '../../../shared/director-styles';
import { DirectionSchema, STYLE_DIMENSIONS, type Direction, type VideoRequest } from '../../../shared/storyboard';
import type { CreativeLLM } from '../llm';
import { directorPaths, listDirectorProjects } from '../store';
import { listCustomStyles, lookupStyle, recentStyles } from '../style-registry';
import { DIRECTOR_SYSTEM } from './director';

/**
 * Etapa −1 — Art Director: antes del concepto, analiza tema, audiencia, objetivo, tipo de información,
 * tono, duración y material disponible y recomienda una dirección creativa (estilo base, mezclas por
 * dimensión y looks para escenas concretas) con dos alternativas. No repite por inercia los últimos
 * estilos usados: si elige uno de ellos, debe justificarlo.
 */
export const DirectionAnalysisSchema = z.object({
  topic: z.string(),
  audience: z.string(),
  goal: z.string(),
  infoType: z.string().describe('Kind of information: process, data, story, opinion, product, list of tips, comparison…'),
  tone: z.string(),
  material: z.string().describe('Visual material available or implied: photos of real things, interfaces, only words, data…'),
});
export type DirectionAnalysis = z.infer<typeof DirectionAnalysisSchema>;

const LlmDirectionSchema = z.object({
  base: z.string().describe('Style id from the catalog'),
  blend: z.array(z.object({ style: z.string(), dims: z.array(z.enum(STYLE_DIMENSIONS)) })).describe('0–2 other styles and which dimensions to take from each; empty when a single style is best'),
  looks: z.array(z.string()).describe('0–2 style ids usable for specific scenes (e.g. data scenes inside a documentary); empty if not needed'),
  displayFont: z.string().nullable().describe('Optional headline font id from the type list, to give this direction its own voice; null keeps the style font'),
  textFont: z.string().nullable().describe('Optional body font id from the type list; null keeps the style font'),
  name: z.string().describe('Short name for this direction (in the request language)'),
  rationale: z.string().describe('Why this direction fits (2–3 sentences, in the request language)'),
});
const ProposalSchema = z.object({ analysis: DirectionAnalysisSchema, recommended: LlmDirectionSchema, alternatives: z.array(LlmDirectionSchema).describe('Two genuinely different alternatives') });

export interface DirectionProposal {
  analysis: DirectionAnalysis | null;
  recommended: Direction;
  alternatives: Direction[];
  /** Estilos recientes que se evitaron (o se repitieron con justificación). */
  recent: string[];
  source: 'llm' | 'offline';
}

export interface ArtDirector {
  propose(req: VideoRequest): Promise<DirectionProposal>;
}

/** Catálogo de estilos para el modelo (integrados y personalizados). */
export function styleCatalog(): string {
  const builtin = Object.values(STYLES).map((s) => `- ${s.id} · ${s.name} [${s.family}] — ${s.description} Best for: ${s.bestFor}. Rhythm: ${s.rhythm.pace}; density: ${s.layout.density}.`);
  const custom = listCustomStyles().map((c) => `- ${c.id} · ${c.name} [personalizada] — ${c.description || `base ${c.direction.base}`}`);
  return `Style catalog (ids):\n${[...builtin, ...custom].join('\n')}`;
}

/** Estilos de los últimos proyectos (más recientes primero). */
export function lastUsedStyles(n = 3): string[] {
  const projects = listDirectorProjects()
    .slice(0, 8)
    .map((p) => {
      try {
        return { request: JSON.parse(fs.readFileSync(directorPaths(p.id).request, 'utf8')) as VideoRequest };
      } catch {
        return { request: null };
      }
    });
  return recentStyles(projects, n);
}

/** Normaliza una dirección de la IA: ids existentes, dimensiones válidas, sin duplicados. */
function cleanDirection(d: z.infer<typeof LlmDirectionSchema>): Direction | null {
  if (!lookupStyle(d.base)) return null;
  const blend = d.blend.filter((b) => b.style !== d.base && STYLES[b.style] && b.dims.length).slice(0, 2);
  const looks = [...new Set(d.looks)].filter((id) => id !== d.base && lookupStyle(id)).slice(0, 2);
  // La manuscrita no sirve como cuerpo ni titular de un video entero: solo se elige a mano
  const font = (k: string | null) => (k && k in FONT_STACKS && k !== 'caveat' ? k : undefined);
  return DirectionSchema.parse({ base: d.base, blend, looks, overrides: { displayFont: font(d.displayFont), textFont: font(d.textFont) }, name: d.name.slice(0, 60), rationale: d.rationale.slice(0, 600) });
}

export class LLMArtDirector implements ArtDirector {
  constructor(private llm: CreativeLLM) {}
  async propose(req: VideoRequest): Promise<DirectionProposal> {
    const recent = lastUsedStyles();
    const user = `Video request:
"""
${req.prompt.slice(0, 6000)}
"""
Length ${req.durationSec} s · format ${req.format} · language ${req.language}.

${styleCatalog()}

Recently used styles (most recent first): ${recent.join(', ') || 'none'}. Do NOT pick these by habit: choose one only if it is clearly the best fit, and then say why in the rationale.

First analyse the request: topic, audience, goal, type of information, tone, and the visual material available or implied (real photographable subjects? fictional interfaces? only strong words? data?). Then recommend a creative direction:
- base: the style whose composition logic, rhythm and density fit best (consider the length: very short videos suit rapid styles; long, reflective ones suit slow styles).
- blend: only if a real combination improves it (e.g. documentary photography with Swiss typography and layout). Take whole dimensions (${STYLE_DIMENSIONS.join(', ')}). Never blend more than 2 styles.
- looks: secondary styles for specific scenes only when the content changes nature (e.g. an infographic scene inside a documentary).
- displayFont / textFont (optional): a type pairing from this list when it gives the direction a more fitting or less repeated voice than the style's own fonts. Display faces must stay legible as big headlines; script faces (caveat) only as text accents, never display:
${EXTRA_FONTS.filter((f) => f.key !== 'caveat').map((f) => `  ${f.key}: ${f.family} — ${f.voice}`).join('\n')}
- Respect explicit visual directions, brand identities or colours in the request: if the request names a style or a brand look, follow it.
Also give two genuinely different alternatives. Names and rationales in ${req.language === 'es' ? 'Spanish' : 'English'}.`;
    const r = await this.llm.generate({ label: 'la dirección creativa', system: DIRECTOR_SYSTEM, user, schema: ProposalSchema });
    const recommended = cleanDirection(r.recommended) ?? offlineDirection(req, recent);
    const alternatives = r.alternatives.map(cleanDirection).filter((x): x is Direction => !!x && x.base !== recommended.base).slice(0, 2);
    return { analysis: r.analysis, recommended, alternatives, recent, source: 'llm' };
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);

/** Puntuación local de afinidad entre el texto de la petición y un estilo (sin IA). */
export function scoreStyle(req: Pick<VideoRequest, 'prompt' | 'durationSec'>, s: StyleSystem, recent: string[]): number {
  const words = new Set(norm(req.prompt));
  const vocab = norm(`${s.bestFor} ${s.description} ${s.family}`);
  let score = vocab.filter((w) => words.has(w) || [...words].some((x) => x.length > 5 && (x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5))))).length;
  // Duración: los estilos rápidos encajan con piezas cortas; los lentos, con piezas largas
  if (req.durationSec <= 30 && s.rhythm.pace === 'rapid') score += 1.5;
  if (req.durationSec >= 60 && s.rhythm.pace === 'slow') score += 1;
  if (req.durationSec <= 30 && s.rhythm.pace === 'slow') score -= 1.5;
  // No repetir por inercia
  const r = recent.indexOf(s.id);
  if (r >= 0) score -= 5 - r * 1.5; // el último usado pesa más
  return score;
}

/** Dirección local por afinidad de palabras clave, duración y variedad respecto a los últimos proyectos. */
export function offlineDirection(req: Pick<VideoRequest, 'prompt' | 'durationSec'>, recent: string[]): Direction {
  const ranked = Object.values(STYLES)
    .map((s) => ({ s, score: scoreStyle(req, s, recent) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0]!.s;
  return { base: best.id, blend: [], looks: [], overrides: {}, name: best.name, rationale: `Elegido por afinidad con el tema y la duración (${best.bestFor}).` };
}

export class OfflineArtDirector implements ArtDirector {
  async propose(req: VideoRequest): Promise<DirectionProposal> {
    const recent = lastUsedStyles();
    const recommended = offlineDirection(req, recent);
    const alternatives = Object.values(STYLES)
      .filter((s) => s.id !== recommended.base)
      .map((s) => ({ s, score: scoreStyle(req, s, recent) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map(({ s }): Direction => ({ base: s.id, blend: [], looks: [], overrides: {}, name: s.name, rationale: s.bestFor }));
    return { analysis: null, recommended, alternatives, recent, source: 'offline' };
  }
}
