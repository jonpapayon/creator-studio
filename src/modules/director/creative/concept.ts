import { z } from 'zod';
import { resolveMainStyle } from '../style-registry';
import { ConceptSchema, type Concept, type VideoRequest } from '../../../shared/storyboard';
import type { CreativeLLM } from '../llm';
import { LANGUAGE_NAME } from './budget';
import { DIRECTOR_SYSTEM } from './director';
import { CATALOG } from './storyboard';

/**
 * Etapa 0 — Concept Director: antes del guion, propone 2–3 conceptos distintos (metáfora, motivo visual,
 * arco, componentes que la encarnan y ritmo claro/oscuro). El concepto elegido da unidad visual al video y
 * evita que cada escena se decida aislada.
 */
const ProposalSchema = z.object({
  concepts: z.array(ConceptSchema).min(2).max(3),
  recommended: z.number().int().describe('Index (0-based) of the concept you recommend'),
});
export type ConceptProposal = { concepts: Concept[]; recommended: number };

export interface ConceptDirector {
  propose(req: VideoRequest): Promise<ConceptProposal>;
}

export class LLMConceptDirector implements ConceptDirector {
  constructor(private llm: CreativeLLM) {}

  async propose(req: VideoRequest): Promise<ConceptProposal> {
    const style = resolveMainStyle(req);
    const user = `Video request:
"""
${req.prompt.slice(0, 6000)}
"""
Length ${req.durationSec} s · format ${req.format} · visual style: ${req.style === 'auto' && !req.direction ? 'not decided yet (the art director will choose it after the concept)' : style.name}.

${CATALOG}

Propose THREE genuinely different creative concepts for this video (not three wordings of the same idea). For each:
- title: a short name.
- metaphor: the central visual metaphor that makes the idea click (concrete, filmable with motion graphics, not a cliché like "a lightbulb" or "puzzle pieces" unless it is used in an unexpected way).
- visualMotif: one recurring visual element that travels through the whole video and evolves (a shape, an object, a fictional interface, a line, a counter...).
- arc: the narrative structure in a few words.
- signatureComponents: 2–5 component names from the library above that best embody the metaphor.
- rhythm: when to use dark (inverted) scenes.
- why: why it works for this audience.
All text in ${LANGUAGE_NAME[req.language]}, except component names. Respect the request's visual directions, brand names and the "no invented statistics" rule. Then pick the one you recommend.`;
    const r = await this.llm.generate({ label: 'los conceptos', system: DIRECTOR_SYSTEM, user, schema: ProposalSchema });
    const known = new Set(CATALOG.match(/^- ([a-z-]+):/gm)?.map((m) => m.slice(2, -1)) ?? []);
    const concepts = r.concepts.map((c) => ({ ...c, signatureComponents: c.signatureComponents.filter((x) => known.has(x)) }));
    return { concepts, recommended: Math.max(0, Math.min(concepts.length - 1, r.recommended)) };
  }
}

/** Texto del concepto para los prompts de las etapas siguientes. */
export function conceptBrief(c: Concept | null): string {
  if (!c) return '';
  return `Chosen creative concept (every scene must serve it; keep its motif recurring and evolving):
- Concept: ${c.title}
- Metaphor: ${c.metaphor}
- Visual motif: ${c.visualMotif}
- Arc: ${c.arc}
- Signature components: ${c.signatureComponents.join(', ') || '—'}
- Light/dark rhythm: ${c.rhythm || '—'}`;
}
