import { z } from 'zod';
import type { VideoRequest } from '../../../shared/storyboard';
import type { CreativeLLM } from '../llm';
import { LANGUAGE_NAME, wordBudget } from './budget';
import { conceptBrief } from './concept';

/** Etapa 1 — Creative Director: interpreta el objetivo, la audiencia, el mensaje y el gancho. */
export const CreativeBriefSchema = z.object({
  objective: z.string().describe('What the viewer should understand or do after watching'),
  audience: z.string().describe('Who the video is for, concretely'),
  keyMessage: z.string().describe('The single idea the video must land, one sentence'),
  tone: z.string().describe('Two or three adjectives'),
  hook: z.string().describe('Opening line of narration (max 14 words). Creates curiosity or tension; no greetings, no "In this video"'),
  title: z.string().describe('Short internal title for the project'),
});
export type CreativeBrief = z.infer<typeof CreativeBriefSchema>;

export interface CreativeDirector {
  brief(req: VideoRequest): Promise<CreativeBrief>;
}

export const DIRECTOR_SYSTEM = `You are the creative director of a studio that makes short educational and explainer videos with professional motion graphics.
You think like a senior motion designer and a science communicator: one clear idea per video, concrete examples, no filler, no clichés, no hype.
Never invent statistics. If a number is not common, well-established knowledge, do not use it.`;

export class LLMCreativeDirector implements CreativeDirector {
  constructor(private llm: CreativeLLM) {}

  brief(req: VideoRequest): Promise<CreativeBrief> {
    const user = `Video idea from the user:
"""
${req.prompt}
"""

Constraints:
- Language of all viewer-facing text: ${LANGUAGE_NAME[req.language]} (correct spelling, accents and punctuation).
- Total length: ${req.durationSec} seconds (~${wordBudget(req)} narrated words in total).
- Format: ${req.format}.

${conceptBrief(req.concept)}

Write the creative brief: objective, audience, key message, tone, an opening hook and a short title.${req.concept ? ' The hook should open the chosen concept.' : ''}`;
    return this.llm.generate({ label: 'el brief creativo', system: DIRECTOR_SYSTEM, user, schema: CreativeBriefSchema });
  }
}
