import { z } from 'zod';
import type { VideoRequest } from '../../../shared/storyboard';
import type { CreativeLLM } from '../llm';
import { countWords, LANGUAGE_NAME, sceneCountFor, wordBudget } from './budget';
import { DIRECTOR_SYSTEM, type CreativeBrief } from './director';
import { conceptBrief } from './concept';

/** Etapa 2 — Script Generator: narración dividida en beats (uno por escena). */
export const ScriptSchema = z.object({
  beats: z
    .array(
      z.object({
        narration: z.string().describe('Exact narrated sentence(s) for this beat'),
        purpose: z.enum(['hook', 'context', 'explanation', 'example', 'data', 'payoff', 'call-to-action']),
      }),
    )
    .describe('Ordered beats; the first beat narration is the hook'),
});
export type Script = z.infer<typeof ScriptSchema>;

export interface ScriptGenerator {
  script(req: VideoRequest, brief: CreativeBrief): Promise<Script>;
}

export class LLMScriptGenerator implements ScriptGenerator {
  constructor(private llm: CreativeLLM) {}

  async script(req: VideoRequest, brief: CreativeBrief): Promise<Script> {
    const budget = wordBudget(req);
    const n = sceneCountFor(req.durationSec);
    const base = `Creative brief:
${JSON.stringify(brief, null, 2)}

${conceptBrief(req.concept)}

Write the narration script.${req.concept ? ' Follow the concept arc; let the metaphor shape the wording without explaining it heavy-handedly.' : ''}
- Language: ${LANGUAGE_NAME[req.language]}. Flawless spelling and punctuation; it will be read by a TTS voice, so write numbers as they should be spoken only when ambiguous, avoid abbreviations, parentheses and symbols.
- Between ${n.min} and ${n.max} beats. Each beat becomes one visual scene, so each beat carries exactly one idea.
- Total narration: ${Math.round(budget * 0.92)}–${budget} words. This is a hard limit: the video lasts ${req.durationSec} s.
- Beat 1 is the hook: "${brief.hook}" (you may tighten it).
- Short sentences, active voice, concrete images. Spoken, not written, register. No greetings, no "in this video", no rhetorical filler.
- End with a payoff that lands the key message (a call to action only if it fits the objective).
- Only use figures that are well-established; otherwise explain without numbers.`;
    let script = await this.llm.generate({ label: 'el guion', system: DIRECTOR_SYSTEM, user: base, schema: ScriptSchema });
    // Si se sale del presupuesto, se pide una sola corrección concreta.
    const total = script.beats.reduce((a, b) => a + countWords(b.narration), 0);
    if (total > budget * 1.12 || total < budget * 0.75 || script.beats.length < n.min || script.beats.length > n.max) {
      script = await this.llm.generate({
        label: 'el guion (ajuste de duración)',
        system: DIRECTOR_SYSTEM,
        user: `${base}\n\nYour previous draft had ${total} words in ${script.beats.length} beats, which does not fit. Previous draft:\n${JSON.stringify(script, null, 2)}\n\nRewrite it to fit the limits exactly while keeping its best lines.`,
        schema: ScriptSchema,
      });
    }
    return script;
  }
}
