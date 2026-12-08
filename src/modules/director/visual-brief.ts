import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Scene, Storyboard } from '../../shared/storyboard';
import { STOCK_CATEGORIES, type StockCategory } from '../stock/provider';
import type { CreativeLLM } from './llm';

/**
 * Dirección visual de los recursos de stock: antes de buscar, un «montador» decide para cada escena
 * qué debe ver el público, si conviene imagen fija o movimiento, si un plano literal funciona mejor
 * que una metáfora, y escribe varias búsquedas por familia (literal, contexto, emoción, metáfora).
 * Se guarda en visual-brief.json por escena con una huella de lo que la determina: re-renderizar
 * no vuelve a llamar a la IA salvo que cambie la escena.
 */
export const QUERY_FAMILIES = ['literal', 'context', 'emotion', 'metaphor'] as const;
export type QueryFamily = (typeof QUERY_FAMILIES)[number];

export interface SceneVisualBrief {
  sceneId: string;
  /** Huella de los campos de la escena que determinan el brief. */
  hash: string;
  /** Qué debe ver el público (una frase). */
  see: string;
  need: 'still' | 'motion' | 'none';
  approach: QueryFamily;
  queries: Record<QueryFamily, string[]>;
  /** Lo que NO debe aparecer (marcas, texto, contexto equivocado…). */
  avoid: string[];
  category: StockCategory | null;
}

// Esquema para la salida estructurada: sin min/max (se recorta después)
const LLMBrief = z.object({
  scenes: z.array(
    z.object({
      sceneId: z.string(),
      see: z.string().describe('What the audience should see, one concrete sentence in Spanish'),
      need: z.enum(['still', 'motion', 'none']).describe('still photo, moving footage, or no stock image at all'),
      approach: z.enum(QUERY_FAMILIES).describe('which family of shots tells this beat best'),
      literal: z.array(z.string()).describe('2–3 searches for what is literally said'),
      context: z.array(z.string()).describe('2 searches for the situation/place where it happens'),
      emotion: z.array(z.string()).describe('1–2 searches for the feeling of the beat'),
      metaphor: z.array(z.string()).describe('1–2 searches for a visual metaphor of the idea'),
      avoid: z.array(z.string()).describe('up to 5 English tags that must not appear'),
      category: z.enum(STOCK_CATEGORIES).nullable(),
    }),
  ),
});

const SYSTEM = `You are a senior video editor choosing stock footage (Pixabay) for a vertical explainer video.
You never pick by keywords alone. For each scene decide like an editor:
- What does the narration communicate, and what should the audience SEE at that moment?
- Is a literal shot better than a metaphor here? Metaphor only when the literal shot would be banal or impossible.
- Does the beat need movement (motion) or a still image (still)? Choose "none" when an image would distract.
- Would this shot repeat what other scenes already show? Vary subject, scale and setting across the video.
Search queries: English, 1–4 words each, the way Pixabay contributors tag (concrete nouns + one qualifier),
no brand names, no text/screens with words, no sentences. Prefer real people in neutral or positive situations;
never illustrate a negative judgement ("the worst client") with a recognisable person's face.
"avoid": tags that would mean the wrong thing (e.g. "logo", "text", "illustration", a wrong context).`;

const FIELDS = (s: Scene, concept: string) => [s.narration, s.onScreenText, s.visual.assetQuery ?? '', s.purpose ?? '', s.composition, concept].join('|');
export const briefHash = (s: Scene, concept: string) => crypto.createHash('sha1').update(FIELDS(s, concept)).digest('hex').slice(0, 16);

const clean = (q: string[], n: number) => [...new Set(q.map((x) => x.trim().toLowerCase().replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim()).filter((x) => x && x.split(' ').length <= 5))].slice(0, n);

/** Lee los briefs guardados, genera los que falten o hayan cambiado y los guarda. */
export async function visualBriefs(params: {
  file: string;
  storyboard: Storyboard;
  scenes: Scene[];
  llm: CreativeLLM;
}): Promise<Map<string, SceneVisualBrief>> {
  const concept = params.storyboard.treatment?.concept ?? '';
  const saved: SceneVisualBrief[] = fs.existsSync(params.file) ? (JSON.parse(fs.readFileSync(params.file, 'utf8')) as SceneVisualBrief[]) : [];
  const out = new Map<string, SceneVisualBrief>();
  for (const s of params.scenes) {
    const b = saved.find((x) => x.sceneId === s.id && x.hash === briefHash(s, concept));
    if (b) out.set(s.id, b);
  }
  const missing = params.scenes.filter((s) => !out.has(s.id));
  if (missing.length) {
    const t = params.storyboard.treatment;
    const all = params.storyboard.scenes.map((s) => `${s.id}: «${s.narration}»`).join('\n');
    const user = [
      `Video: ${params.storyboard.title}`,
      t ? `Idea: ${t.idea}\nVisual concept: ${t.concept}` : '',
      `Visual style: ${params.storyboard.direction?.name ?? params.storyboard.style}`,
      `Full narration (for context and to avoid repeating shots):\n${all}`,
      `Scenes that need a stock image:`,
      ...missing.map((s) => `- ${s.id} · composition ${s.composition} · purpose: ${s.purpose ?? '—'} · on screen: «${s.onScreenText}» · current search: ${s.visual.assetQuery ?? '—'}`),
    ]
      .filter(Boolean)
      .join('\n\n');
    const r = await params.llm.generate({ label: 'la dirección visual de los recursos', system: SYSTEM, user, schema: LLMBrief, effort: 'medium' });
    for (const s of missing) {
      const g = r.scenes.find((x) => x.sceneId === s.id);
      if (!g) continue;
      out.set(s.id, {
        sceneId: s.id,
        hash: briefHash(s, concept),
        see: g.see.trim().slice(0, 200),
        need: g.need,
        approach: g.approach,
        queries: { literal: clean(g.literal, 3), context: clean(g.context, 2), emotion: clean(g.emotion, 2), metaphor: clean(g.metaphor, 2) },
        avoid: clean(g.avoid, 6),
        category: g.category,
      });
    }
    const keep = saved.filter((x) => !out.has(x.sceneId));
    fs.mkdirSync(path.dirname(params.file), { recursive: true });
    fs.writeFileSync(params.file, JSON.stringify([...keep, ...out.values()], null, 2));
  }
  return out;
}
