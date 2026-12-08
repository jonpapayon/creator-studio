import { z } from 'zod';
import { STYLES, type StyleSystem } from '../../../shared/director-styles';
import { directionOf, lookupStyle, resolveMainStyle } from '../style-registry';
import {
  LayerSchema,
  MotifSchema,
  type Motif,
  CameraSchema,
  CompositionSchema,
  SfxSchema,
  StoryboardSchema,
  TransitionSchema,
  type Scene,
  type Storyboard,
  type VideoRequest,
} from '../../../shared/storyboard';
import type { CreativeLLM } from '../llm';
import { LANGUAGE_NAME, WORDS_PER_SEC, countWords } from './budget';
import { DIRECTOR_SYSTEM, type CreativeBrief } from './director';
import { conceptBrief } from './concept';
import { checkQuality, minSceneSec } from '../../../shared/quality';
import { ITEM_RULES, DataRefSchema, StagingSchema } from '../../../shared/storyboard';
import type { Script } from './script';

/**
 * Etapa 3 — Storyboard Generator: convierte el guion en escenas que combinan componentes
 * de la biblioteca de motion graphics. Salida validada con StoryboardSchema (Zod) y corregida
 * por el modelo si no cumple las reglas.
 */

// Esquema "suelto" para la salida estructurada; las reglas finas las aplica StoryboardSchema.
const LlmSceneSchema = z.object({
  narration: z.string(),
  onScreenText: z.string().describe('Max 9 words. Not a copy of the narration: a headline that complements it'),
  composition: CompositionSchema,
  emphasis: z.string().nullable().describe('One word or short phrase from onScreenText to highlight, or null'),
  items: z.array(z.string()).describe('Elements of the component, see the catalog (steps, messages, stages, appointments, nodes, "a|b" pairs); empty for kinetic-title/counter/progress/photo-focus'),
  series: z.array(z.number()).describe('One number per item for bar-chart (and optionally funnel); empty otherwise. Requires source'),
  value: z.number().nullable(),
  prefix: z.string().nullable(),
  suffix: z.string().nullable(),
  label: z.string().nullable().describe('Counter/progress caption; chat closing system line; split-screen headers "A|B"; calendar reminder text; flow hub name; end-card brand name'),
  source: z.string().nullable().describe('Verifiable source for any figure (organisation + year), else null'),
  assetQuery: z.string().nullable().describe('English stock-photo search, 2–4 concrete nouns, for photo-focus only'),
  media: z
    .enum(['photo', 'video'])
    .nullable()
    .optional()
    .describe('For scenes with a stock image (photo-focus, collage, canvas image layer): "video" when real motion tells the story better (hands at work, traffic, a busy counter, pouring coffee); otherwise photo/null. Use video in at most 1–3 scenes.'),
  data: z
    .object({
      provider: z.enum(['owid', 'worldbank']),
      indicator: z.string().describe('owid: grapher chart slug (e.g. life-expectancy, co2-emissions-per-capita, share-of-individuals-using-the-internet) · worldbank: indicator code (e.g. NY.GDP.PCAP.CD, SL.UEM.TOTL.ZS, FP.CPI.TOTL.ZG)'),
      entities: z.array(z.string()).describe('1–6 ISO 3166-1 alpha-3 codes (MEX, USA, BRA); world: OWID_WRL (owid) or WLD (worldbank)'),
      from: z.number().nullable().describe('first year or null'),
      to: z.number().nullable().describe('last year or null'),
    })
    .nullable()
    .optional()
    .describe('Real public data for line-chart / map (and optionally bar-chart / counter): only when the narration states a real-world statistic that these sources cover. Never invent figures.'),
  inverted: z.boolean().describe('Dark (negative) scene, to mark a turn in the story or the closing; use sparingly'),
  camera: CameraSchema,
  transition: TransitionSchema.describe('Transition INTO this scene'),
  sfx: SfxSchema,
  purpose: z.string().nullable().optional().describe('What this scene does for the story, in one short sentence (e.g. "turn: the cost is ours")'),
  staging: z
    .object({
      backdrop: z.enum(['auto', 'full', 'quiet', 'off']).optional().describe('off = plain background for a clean, still beat; quiet = faint decoration; auto = default'),
      anchor: z.enum(['top', 'center', 'bottom']).optional().describe('Vertical placement of the block in 9:16; vary it so frames do not all share the same top-heavy layout'),
      headline: z.enum(['show', 'none']).optional().describe('none = the visual speaks alone (only for strongly visual scenes)'),
      hold: z.boolean().optional().describe('true = deliberate stillness: no camera move (use after a fast burst)'),
      type: z.enum(['style', 'giant', 'stack']).optional().describe('kinetic-title only: giant = key word full-bleed poster; stack = one word per line; style = default'),
    })
    .nullable()
    .optional()
    .describe('Per-scene staging; null for defaults'),
  look: z.string().nullable().optional().describe('Secondary style id for THIS scene (only one of the direction\'s looks, when listed), else null'),
  layers: z.array(LayerSchema).describe('Free-composition layers: the whole scene for "canvas"; for other components only small decorative layers (badge, icon, shape, particles) in empty margins. Empty array if not needed'),
});
const LlmStoryboardSchema = z.object({
  scenes: z.array(LlmSceneSchema),
  motif: z
    .object({
      kind: MotifSchema.shape.kind,
      position: MotifSchema.shape.position,
      states: z.array(z.object({ scene: z.string().describe('Scene id, e.g. "s1"'), value: z.string().describe('Value shown from that scene on, ≤24 chars') })).describe('At least the first scene; add an entry whenever the value changes'),
      hideIn: z.array(z.string()),
    })
    .nullable()
    .describe('Persistent motif from the concept (top band through the whole video), or null'),
});

/** Motivo de la IA (lista de estados) → motivo del storyboard (estado por id de escena). */
function toMotif(m: z.infer<typeof LlmStoryboardSchema>['motif'] | undefined): Motif | null {
  if (!m || !m.states.length) return null;
  return { kind: m.kind, position: m.position, hideIn: m.hideIn, states: Object.fromEntries(m.states.map((x) => [x.scene.trim(), x.value.trim().slice(0, 24)])) };
}
type LlmScene = z.infer<typeof LlmSceneSchema>;

export const CATALOG = `Component library (choose one per scene, parametrise it; you cannot create new components):
- kinetic-title: headline animated word by word, emphasised word in accent colour. For hooks, claims, transitions of thought. Uses onScreenText + emphasis.
- counter: one big number counting up, prefix/suffix (e.g. "%", "M", "x"), label below and source line. ONLY for well-established figures with a verifiable source.
- progress: animated bar 0–100 with label and source. For proportions with a verifiable source.
- bar-chart: 2–5 horizontal bars (items = short labels ≤18 chars, series = values, suffix = unit) with a mandatory source. For comparing real, sourced figures.
- line-chart: how a real-world indicator evolved over the years for 1–4 countries (data = {provider, indicator, entities, from}). The figures come from Our World in Data / World Bank, never from you; items/series empty. Only for statistics these sources actually publish (population, GDP, life expectancy, internet use, CO2, inflation, unemployment…).
- map: the same open data shown geographically: the named countries light up when the narration says them, each with its latest value (data required; 1–6 countries; world aggregates appear as a caption).
- process: 2–4 step diagram drawn with connectors (items ≤28 chars). For mechanisms, cause → effect, how-it-works.
- flow: automation/integration hub; a central node (label = hub name, e.g. "Sistema") connects to 2–4 tools (items ≤18 chars, e.g. "WhatsApp", "Calendario", "Base de clientes", "Reseñas") and data pulses travel between them. Icons are chosen from the item words.
- timeline: 2–4 moments on an axis, items "when|what" (each part ≤26 chars), e.g. "0 min|Pregunta el precio". For sequences in time, waiting, escalation.
- checklist: 2–4 items ticking in (items ≤28 chars). For tips, requirements, recaps.
- split-screen: before/after comparison; label = two headers "A|B" (e.g. "Sin procesos|Con procesos"), items = 2–4 rows "bad|good" (each part ≤24 chars). The left side gets crossed out, the right side ticked.
- notifications: incoming message notifications piling up with an unread badge (items = 2–5 message previews ≤44 chars, label = generic app name like "Mensajes", value = unread count shown at the end). For demand, overload, being ignored. No brand logos.
- chat: fictional chat interface (items = 1–4 messages ≤56 chars; prefix a message with ">" if the business sends it), value = minutes the customer waits (a clock fast-forwards), label = closing system line (e.g. "El cliente salió del chat"). For customer conversations, slow replies, abandonment.
- calendar: weekly calendar where 2–4 appointments drop in by themselves (items like "Mar 10:00 Corte", ≤24 chars), label = reminder text sent at the end (e.g. "Mañana 10:00 · confirma tu cita"). For booking, scheduling, reminders.
- funnel: 3–4 stage funnel (items ≤24 chars) with customers falling through and leaking out at each stage; series optional (then source required). For drop-off, lost leads, conversion.
- photo-focus: photo card with parallax plus headline (assetQuery in English). Use at most twice per video.
- collage: editorial collage of geometric blocks, an optional photo (assetQuery) and 0–4 sticker tags (items ≤22 chars). For mood, context, a list of keywords.
- network-title: hook headline where each word slams in on a beat over a data network that forms behind it. For scroll-stopping openings.
- data-scatter: business information scattered and disconnected (items = 3–6 sources ≤22 chars, e.g. "Conversaciones", "Ventas", "Citas", "Clientes", "Hojas de Excel", "Cancelaciones"); cards appear when named and float unconnected.
- data-converge: the same sources fly into an ordered system around a core (label = core name, e.g. "Memoria operativa") and connect one by one. Use right after data-scatter with the same items.
- query: fictional business-intelligence interface; items[0] = the question typed in the field, items[1..] = answer rows; label = mode: intro (field + suggestion chips), bars (ranking), list (inactive clients), heatmap (weekly pattern), segments (client types). All figures are illustrative and labelled as such.
- statement-close: closing where the final phrase fills the screen; label = brand wordmark (required), items = optional website.
- end-card: closing brand card; label = brand name (required), onScreenText = tagline, items = optional single contact line (URL/handle). Only for the last scene and only if a brand is given.
- canvas: FREE COMPOSITION built from layers (use it when no component fits the concept's metaphor, or for the concept's signature images). The headline sits on top; layers live in the area below, positioned with x, y, w, h as fractions (0–1) of that area. Layer types: text (size s/m/l/xl), shape (detail: rect, circle, ring, line, arrow), icon (text: any Lucide icon name in kebab-case — e.g. receipt, hand-coins, trending-down, piggy-bank, scale, hourglass, truck, users-round — pick the most precise one; or one of the built-in chat, calendar, users, bell, star, refresh, mail, clock, money, bolt, check, phone, chart, store, cross, database, send, dot), counter (value + detail suffix + text label; illustrative unless sourced), connector (from/to = layer indexes), badge, card (text title + detail line), particles (value = density), bar (value 0–100 + text label), image (uses the scene's assetQuery photo). enter.anim: fade, rise, pop, draw, wipe, type, mask; enter.word = the narration word that triggers it (preferred) or enter.sec; loop: float, pulse, spin, drift; tone: ink, primary, accent, muted, surface; sfx per layer (sparse). Keep 3–10 layers, text layers must not overlap, leave margins. Use canvas for at most 2–3 scenes per video (the concept's signature images); the rest should use the specialised components.
Layers on other components: only small decorative layers (badge, icon, shape, particles) in empty margins, never over text.
Motif (storyboard level, optional but recommended when the concept has a recurring element): kind counter | clock | tag | progress | dots, shown in the top band through the whole video; states = list of {scene, value}: the value shown from that scene on (e.g. s1 "DÍA 1", s6 "DÍA 2"; clock "09:14"; progress "40%"), always including s1; hideIn = scene ids where it hides (e.g. the closing).
Transitions available (the style decides which are allowed): cut, fade, slide-up, wipe, zoom, iris (circle opening), push (scenes slide sideways), bars (horizontal bars fill).
Scene "inverted": true renders the scene on the dark palette (good for the turn to the solution and for the end card); keep most scenes light.
Camera: push-in (default, slow), drift (lateral float for calm scenes), none (only for dense diagrams and interfaces).
SFX for the scene entrance (sparse, none for most): whoosh on strong transitions, impact for a hard statement or the end card, rise before a reveal, pop/tick/click/notify for small accents. Components already add their own subtle cue sounds (notifications, messages, steps), so do not duplicate them.`;

/**
 * Presupuestos por componente para la IA: segundos mínimos para que la animación se vea completa y texto
 * que cabe. Se calculan con las mismas reglas que el control de calidad (minSceneSec, ITEM_RULES).
 */
export function budgetsText(): string {
  const probe = (composition: string, items: number, extra: Record<string, unknown> = {}) =>
    minSceneSec({ id: 's1', durationSec: 3, minDurationSec: null, narration: 'x', onScreenText: 'x', composition, inverted: false, layers: [], cueShift: 0, voiceTake: 0, camera: 'none', transition: 'cut', sfx: 'none', visual: { emphasis: null, items: Array(items).fill('x'), series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, ...extra } } as never);
  const lines = Object.entries(ITEM_RULES).map(([c, r]) => `- ${c}: ${r!.min}–${r!.max} items, ≤${r!.chars} chars each; needs ≥${probe(c, r!.max).toFixed(1)} s with ${r!.max} items (≥${probe(c, Math.max(1, r!.min)).toFixed(1)} s with ${Math.max(1, r!.min)}).`);
  return `Timing and text budgets (a scene lasts about as long as its narration: ~2.5 words per second, so a 10-word narration ≈ 4 s):
${lines.join('\n')}
- chat with a wait clock and closing line: add ~3 s. calendar with a reminder: add ~1.6 s.
- On-screen reading limit: headline + items must be readable in the scene time (≈3 words per second). Prefer fewer, shorter items; if the narration is short, use fewer items or a simpler component.
- Give each scene enough narration to cover its component's minimum time, or choose a lighter component.`;
}

export interface StoryboardGenerator {
  storyboard(req: VideoRequest, brief: CreativeBrief, script: Script): Promise<Storyboard>;
}

export interface SceneRegenerator {
  /**
   * Reescribe una sola escena manteniendo el resto intacto.
   * mode 'visual': conserva la narración y solo cambia la puesta en escena.
   */
  regenerateScene(req: VideoRequest, brief: CreativeBrief, sb: Storyboard, sceneId: string, opts: { mode: 'all' | 'visual'; instruction?: string }): Promise<Storyboard>;
}

export class LLMStoryboardGenerator implements StoryboardGenerator, SceneRegenerator {
  /** Puntuación de calidad antes y después de la ronda de corrección (para el banco de pruebas y los registros). */
  lastQuality: { before: number; after: number; rounds: number } | null = null;
  constructor(private llm: CreativeLLM) {}

  async storyboard(req: VideoRequest, brief: CreativeBrief, script: Script): Promise<Storyboard> {
    const style = resolveMainStyle(req);
    const base = `Creative brief:
${JSON.stringify(brief, null, 2)}

Original request (follow its visual directions, brand names and scene intentions when present):
${req.prompt.slice(0, 6000)}

Narration script (one beat = one scene, ${req.verbatim ? 'the narration is the client\'s approved script: copy it EXACTLY, character by character' : 'keep the narration text verbatim unless it has an error'}):
${script.beats.map((b, i) => `${i + 1}. [${b.purpose}] ${b.narration}`).join('\n')}

Visual style:
${styleGuide(req, style)}

${conceptBrief(req.concept)}

${CATALOG}

${budgetsText()}

Rules:
- Exactly one scene per beat, in order.
- On-screen text in ${LANGUAGE_NAME[req.language]}, flawless spelling, max 9 words, complements (never duplicates) the narration. Subtitles already show the narration.
- Vary compositions: never three equal compositions in a row; use at least ${Math.min(6, Math.ceil(script.beats.length * 0.6))} different components; prefer a strong visual opener for the hook. Favour interfaces and diagrams over plain titles: a video must not feel like a slideshow.
- If the concept has a recurring element, express it with the storyboard motif and, where it matters, a canvas scene.
- Numbers inside items, labels or headlines are only allowed if they are sourced (source field) or obviously illustrative examples (then say so in the label, e.g. "Ejemplo").
- Numbers on screen only with a verifiable source in "source"; if you are not sure, use another component.
- Animation intensity requested: ${req.intensity}. Format: ${req.format}.`;

    let raw = await this.llm.generate({ label: 'el storyboard', system: DIRECTOR_SYSTEM, user: base, schema: LlmStoryboardSchema });
    let result = StoryboardSchema.safeParse(toStoryboard(req, brief, raw.scenes, toMotif(raw.motif)));
    for (let attempt = 0; !result.success && attempt < 2; attempt++) {
      const problems = result.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n');
      raw = await this.llm.generate({
        label: 'el storyboard (corrección)',
        system: DIRECTOR_SYSTEM,
        user: `${base}\n\nYour previous storyboard:\n${JSON.stringify(raw, null, 2)}\n\nIt failed validation:\n${problems}\n\nReturn the corrected storyboard.`,
        schema: LlmStoryboardSchema,
      });
      result = StoryboardSchema.safeParse(toStoryboard(req, brief, raw.scenes, toMotif(raw.motif)));
    }
    if (!result.success) {
      throw new Error(`Storyboard no válido tras 2 correcciones:\n${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n')}`);
    }
    let sb = result.data;
    // Control de calidad dentro del bucle: la IA recibe los avisos concretos (texto, ritmo, sincronía, variedad)
    const before = checkQuality(sb, { format: req.format, language: req.language, style });
    const actionable = before.issues.filter((i) => i.level !== 'info' && ['legibility', 'pacing', 'sync', 'variety', 'spelling', 'data'].includes(i.check));
    this.lastQuality = { before: before.score, after: before.score, rounds: 0 };
    if (actionable.length) {
      const fix = await this.llm.generate({
        label: 'el storyboard (calidad)',
        system: DIRECTOR_SYSTEM,
        user: `${base}\n\nYour storyboard:\n${JSON.stringify(raw, null, 2)}\n\nIt is valid, but the quality check found these problems (scene numbers are 1-based):\n${actionable.map((i) => `- ${i.message}`).join('\n')}\n\nReturn the improved storyboard: same beats and order, narration copied EXACTLY (do not change it: the length is calibrated to the requested duration); shorten on-screen text and items, use fewer items or a lighter component where the time is short, and make sure the narration names the items it shows.`,
        schema: LlmStoryboardSchema,
      });
      const candidate = StoryboardSchema.safeParse(toStoryboard(req, brief, fix.scenes, toMotif(fix.motif)));
      if (candidate.success && candidate.data.scenes.length === sb.scenes.length) {
        const after = checkQuality(candidate.data, { format: req.format, language: req.language, style });
        this.lastQuality = { before: before.score, after: after.score, rounds: 1 };
        if (after.score >= before.score) sb = candidate.data;
      }
    }
    return this.proofread(req, sb);
  }

  async regenerateScene(req: VideoRequest, brief: CreativeBrief, sb: Storyboard, sceneId: string, opts: { mode: 'all' | 'visual'; instruction?: string }): Promise<Storyboard> {
    const index = sb.scenes.findIndex((s) => s.id === sceneId);
    if (index < 0) throw new Error(`Escena no encontrada: ${sceneId}`);
    const current = sb.scenes[index]!;
    const style = resolveMainStyle(sb);
    const outline = sb.scenes.map((s, i) => `${i + 1}. [${s.composition}] "${s.onScreenText}" — ${s.narration}${i === index ? '   <== SCENE TO REWRITE' : ''}`).join('\n');
    const base = `Creative brief:
${JSON.stringify(brief, null, 2)}

Current storyboard (keep every other scene as is):
${outline}

Visual style:
${styleGuide({ ...req, style: sb.style, direction: sb.direction }, style)}

${CATALOG}

Rewrite scene ${index + 1} only. It must still flow from scene ${index} into scene ${index + 2}.
${opts.mode === 'visual' ? `Keep this narration EXACTLY: "${current.narration}". Change only the visual treatment (component, on-screen text, parameters, transition).` : `You may rewrite the narration, keeping roughly the same length (${countWords(current.narration)} words).`}
${opts.instruction?.trim() ? `Director's note for this scene: ${opts.instruction.trim()}` : 'Make it clearly better or different from the current version.'}
Current version: ${JSON.stringify(current)}
On-screen text in ${LANGUAGE_NAME[req.language]}, flawless spelling and grammar, max 9 words. Numbers only with a verifiable source.`;
    const schema = z.object({ scene: LlmSceneSchema });
    let attempt = await this.llm.generate({ label: 'la escena', system: DIRECTOR_SYSTEM, user: base, schema });
    const build = (sc: LlmScene) => {
      if (opts.mode === 'visual') sc = { ...sc, narration: current.narration };
      const one = (toStoryboard(req, brief, [sc]) as Storyboard).scenes[0]!;
      const scene = { ...one, id: current.id, minDurationSec: current.minDurationSec, transition: index === 0 ? 'cut' : one.transition };
      return { ...sb, scenes: sb.scenes.map((s, i) => (i === index ? scene : s)) };
    };
    let result = StoryboardSchema.safeParse(build(attempt.scene));
    if (!result.success) {
      const problems = result.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n');
      attempt = await this.llm.generate({ label: 'la escena (corrección)', system: DIRECTOR_SYSTEM, user: `${base}\n\nYour previous attempt:\n${JSON.stringify(attempt.scene)}\nfailed validation:\n${problems}\nReturn the corrected scene.`, schema });
      result = StoryboardSchema.safeParse(build(attempt.scene));
    }
    if (!result.success) throw new Error(`La escena regenerada no es válida: ${result.error.issues.map((i) => i.message).join('; ')}`);
    return result.data;
  }

  /** Corrección final de ortografía y gramática de todo el texto visible y narrado. */
  private async proofread(req: VideoRequest, sb: Storyboard): Promise<Storyboard> {
    const texts = sb.scenes.map((s) => ({ narration: s.narration, onScreenText: s.onScreenText, emphasis: s.visual.emphasis, items: s.visual.items, label: s.visual.label }));
    const fixed = await this.llm.generate({
      label: 'la corrección ortográfica',
      system: 'You are a meticulous native copy editor.',
      user: `Proofread these video texts in ${LANGUAGE_NAME[req.language]}: spelling, accents, punctuation, grammar (including verb mood and agreement) and idiomatic phrasing. Change only what is wrong; keep length, meaning and tone. "emphasis" must remain an exact substring of "onScreenText". Keep the "|" separators and a leading ">" in items exactly as they are; keep brand names unchanged. Return the same number of entries in the same order.\n\n${JSON.stringify(texts, null, 2)}`,
      schema: ProofSchema,
    });
    if (fixed.scenes.length !== sb.scenes.length) return sb;
    const candidate = {
      ...sb,
      scenes: sb.scenes.map((s, i) => {
        const f = fixed.scenes[i]!;
        return { ...s, narration: f.narration.trim(), onScreenText: f.onScreenText.trim(), visual: { ...s.visual, emphasis: nullIfBlank(f.emphasis), items: f.items.map((x) => x.trim()).filter(Boolean), label: s.composition === 'end-card' ? s.visual.label : nullIfBlank(f.label ?? null) } };
      }),
    };
    const ok = StoryboardSchema.safeParse(candidate);
    return ok.success ? ok.data : sb;
  }
}

const ProofSchema = z.object({
  scenes: z.array(z.object({ narration: z.string(), onScreenText: z.string(), emphasis: z.string().nullable(), items: z.array(z.string()), label: z.string().nullable() })),
});

const nullIfBlank = (s: string | null) => (s && s.trim() ? s.trim() : null);

export function toStoryboard(req: VideoRequest, brief: CreativeBrief, scenes: LlmScene[], motif: Motif | null = null): unknown {
  return {
    version: 1,
    title: brief.title,
    brief: { objective: brief.objective, audience: brief.audience, keyMessage: brief.keyMessage, tone: brief.tone },
    hook: brief.hook,
    style: directionOf(req).base,
    direction: req.direction ?? null,
    motif,
    scenes: scenes.map(
      (s, i): Scene => ({
        id: `s${i + 1}`,
        durationSec: Math.max(1.5, Math.min(12, Math.round((countWords(s.narration) / WORDS_PER_SEC[req.language]) * 10) / 10 + 0.3)),
        minDurationSec: null,
        narration: s.narration.trim(),
        onScreenText: s.onScreenText.trim(),
        composition: s.composition,
        inverted: s.inverted ?? false,
        look: s.look && (req.direction?.looks ?? []).includes(s.look) ? s.look : null,
        purpose: s.purpose?.trim().slice(0, 200) || null,
        staging: s.staging ? StagingSchema.parse(s.staging) : null,
        visual: {
          emphasis: nullIfBlank(s.emphasis),
          items: s.items.map((x) => x.trim()).filter(Boolean),
          series: s.series ?? [],
          value: s.value,
          prefix: nullIfBlank(s.prefix),
          suffix: nullIfBlank(s.suffix),
          label: nullIfBlank(s.label),
          source: nullIfBlank(s.source),
          assetQuery: nullIfBlank(s.assetQuery),
          media: s.media === 'video' ? 'video' : null,
          data: s.data ? (DataRefSchema.safeParse({ ...s.data, from: s.data.from ?? null, to: s.data.to ?? null }).data ?? null) : null,
        },
        camera: s.camera,
        transition: i === 0 ? 'cut' : s.transition,
        sfx: s.sfx,
        layers: s.layers ?? [],
        cueShift: 0,
        voiceTake: 0,
        voiceSegments: [],
      }),
    ),
  };
}

const PACE_TEXT: Record<StyleSystem['rhythm']['pace'], string> = {
  slow: 'slow and contemplative: fewer, longer scenes; let images and words breathe',
  measured: 'measured: one clear idea per scene, steady changes',
  brisk: 'brisk: a new visual beat every few seconds',
  rapid: 'rapid: many short scenes, cut on every new phrase, hook in the first second of each scene',
};
const DENSITY_TEXT: Record<StyleSystem['layout']['density'], string> = {
  sparse: 'SPARSE — one element per scene; lists, diagrams and interfaces with at most 2–3 short items; prefer titles, single numbers and photos',
  balanced: 'BALANCED — 2–4 items per component',
  dense: 'DENSE — information-rich scenes are welcome (up to the component limits), as long as the narration names them',
};

/**
 * Guía visual para el storyboard: la del estilo (o la de la dirección combinada) más el ritmo de edición,
 * la densidad de información y los looks secundarios que pueden usarse en escenas concretas.
 */
export function styleGuide(o: Pick<VideoRequest, 'style' | 'direction'>, style: StyleSystem = resolveMainStyle(o)): string {
  const looks = (o.direction?.looks ?? []).map((id) => lookupStyle(id)).filter((x): x is StyleSystem => !!x);
  const lines = [
    style.guide,
    `Editing rhythm: ${PACE_TEXT[style.rhythm.pace]} (typical scene ${style.rhythm.shotSec[0]}–${style.rhythm.shotSec[1]} s).`,
    `Information density: ${DENSITY_TEXT[style.layout.density]}.`,
    `Preferred components, in order: ${style.preferred.slice(0, 8).join(', ')}. Transitions this style supports: ${style.transitions.join(', ')} (others are replaced).`,
  ];
  if (looks.length) {
    lines.push(
      `Secondary looks available for individual scenes (set "look" to the id only where that language explains the beat better, e.g. a data scene inside a documentary; keep most scenes in the main style, and use each look at least once):\n${looks.map((l) => `- "${l.id}" (${l.name}): ${l.description} Best for: ${l.bestFor}.`).join('\n')}`,
    );
  } else lines.push('Set "look" to null in every scene.');
  return lines.join('\n');
}
