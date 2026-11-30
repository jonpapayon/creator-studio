import { z } from 'zod';

/**
 * AI Video Director — contratos de datos.
 *
 * Este archivo lo comparten el proceso Node (generación, validación) y el bundle de Remotion
 * (composición). No debe importar módulos de Node.
 *
 *   VideoRequest  → lo que pide el usuario
 *   Storyboard    → lo que decide la IA (validado con Zod antes de renderizar)
 *   DirectorTimeline → storyboard + tiempos reales de voz, palabras y recursos (entrada de Remotion)
 */

export const FORMATS = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
} as const;
export const FormatSchema = z.enum(['9:16', '1:1', '16:9']);
export type VideoFormat = z.infer<typeof FormatSchema>;

/** Estilos con sistema de diseño implementado (ver director-styles.ts). */
export const StyleIdSchema = z.enum(['explainer-motion', 'editorial-brutalist', 'brutalist-signal', 'digital-systems', 'documentary']);
export type StyleId = z.infer<typeof StyleIdSchema>;

export const IntensitySchema = z.enum(['low', 'medium', 'high']);
export type Intensity = z.infer<typeof IntensitySchema>;

export const VideoRequestSchema = z.object({
  prompt: z.string().trim().min(8, 'Describe la idea con al menos una frase.').max(8000),
  format: FormatSchema.default('9:16'),
  durationSec: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).default(30),
  style: StyleIdSchema.default('explainer-motion'),
  language: z.enum(['es', 'en']).default('es'),
  /** Voz del proveedor TTS (null = la predeterminada del idioma). */
  voice: z.string().nullable().default(null),
  /** Multiplicador de velocidad de la voz (1 = natural). */
  voiceSpeed: z.number().min(0.8).max(1.25).default(1),
  /** Dirección de la narración (Natural Voice Engine): expresividad, intensidad y pausas. */
  voiceStyle: z
    .object({
      expressiveness: z.number().min(0).max(1).default(0.6),
      intensity: z.number().min(0).max(1).default(0.5),
      pauses: z.enum(['tight', 'natural', 'relaxed']).default('natural'),
    })
    .default({ expressiveness: 0.6, intensity: 0.5, pauses: 'natural' }),
  /** Autoriza usar una voz de pago (API externa) para este video. */
  allowPaid: z.boolean().default(false),
  intensity: IntensitySchema.default('medium'),
  music: z.boolean().default(true),
  /**
   * Origen de la música: auto = pista de library/music acorde al estilo y, si no hay, la banda sonora
   * sintetizada del estilo · library = solo biblioteca · synth = siempre la sintetizada.
   */
  musicMode: z.enum(['auto', 'library', 'synth']).default('auto'),
  sfx: z.boolean().default(true),
  /** Volumen de los efectos respecto a la voz (dB). */
  sfxVolumeDb: z.number().min(-36).max(-6).default(-18),
  /** Efectos sincronizados con los elementos de cada componente (notificaciones, mensajes, pasos…). */
  sfxCues: z.boolean().default(true),
  /** Volumen de la música bajo la voz (dB relativos a la voz). */
  musicUnderVoiceDb: z.number().min(-36).max(-12).default(-24),
  subtitles: z.boolean().default(true),
  /** El prompt trae el guion: la narración se usa palabra por palabra (no se reescribe). */
  verbatim: z.boolean().default(false),
});
export type VideoRequest = z.infer<typeof VideoRequestSchema>;
export type VideoRequestInput = z.input<typeof VideoRequestSchema>;

/* ------------------------------------------------------------------ */
/* Biblioteca de composiciones (la IA elige y parametriza; no genera código) */
/* ------------------------------------------------------------------ */

export const COMPOSITIONS = [
  'kinetic-title',
  'counter',
  'process',
  'progress',
  'photo-focus',
  'checklist',
  'notifications',
  'chat',
  'funnel',
  'bar-chart',
  'timeline',
  'split-screen',
  'calendar',
  'flow',
  'collage',
  'end-card',
  'network-title',
  'data-scatter',
  'data-converge',
  'query',
  'statement-close',
] as const;
export const CompositionSchema = z.enum(COMPOSITIONS);

/** Nombres de los componentes para la interfaz. */
export const COMPOSITION_LABELS: Record<(typeof COMPOSITIONS)[number], string> = {
  'kinetic-title': 'Tipografía cinética',
  counter: 'Contador',
  process: 'Diagrama de proceso',
  progress: 'Barra de progreso',
  'photo-focus': 'Foto con parallax',
  checklist: 'Checklist',
  notifications: 'Notificaciones',
  chat: 'Chat (interfaz)',
  funnel: 'Embudo con fugas',
  'bar-chart': 'Gráfico de barras',
  timeline: 'Línea de tiempo',
  'split-screen': 'Pantalla dividida',
  calendar: 'Calendario',
  flow: 'Flujo de automatización',
  collage: 'Collage editorial',
  'end-card': 'Cierre de marca',
  'network-title': 'Titular con red de datos',
  'data-scatter': 'Información dispersa',
  'data-converge': 'Datos que se conectan',
  query: 'Consulta al negocio (interfaz)',
  'statement-close': 'Cierre con frase final',
};
export type CompositionType = z.infer<typeof CompositionSchema>;

export const TransitionSchema = z.enum(['cut', 'fade', 'slide-up', 'wipe', 'zoom']);
export type TransitionType = z.infer<typeof TransitionSchema>;
export const CameraSchema = z.enum(['none', 'push-in', 'drift']);
export const SfxSchema = z.enum(['none', 'whoosh', 'pop', 'tick', 'notify', 'click', 'impact', 'rise']);
export type SfxType = z.infer<typeof SfxSchema>;

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Elementos admitidos por componente: cantidad, longitud por parte y si van en pares «a|b». */
export const ITEM_RULES: Partial<Record<CompositionType, { min: number; max: number; chars: number; pair?: boolean }>> = {
  process: { min: 2, max: 4, chars: 28 },
  checklist: { min: 2, max: 4, chars: 28 },
  notifications: { min: 2, max: 5, chars: 44 },
  chat: { min: 1, max: 4, chars: 56 },
  funnel: { min: 3, max: 4, chars: 24 },
  'bar-chart': { min: 2, max: 5, chars: 18 },
  timeline: { min: 2, max: 4, chars: 26, pair: true },
  'split-screen': { min: 2, max: 4, chars: 24, pair: true },
  calendar: { min: 2, max: 4, chars: 24 },
  flow: { min: 2, max: 4, chars: 18 },
  collage: { min: 0, max: 4, chars: 22 },
  'end-card': { min: 0, max: 1, chars: 40 },
  'data-scatter': { min: 3, max: 6, chars: 22 },
  'data-converge': { min: 3, max: 6, chars: 22 },
  query: { min: 1, max: 5, chars: 56 },
  'statement-close': { min: 0, max: 1, chars: 40 },
};

/** Visualizaciones de la interfaz de consulta (query): el modo va en visual.label. */
export const QUERY_MODES = ['intro', 'bars', 'list', 'heatmap', 'segments'] as const;

export const VisualSchema = z.object({
  /** Palabra o expresión del texto en pantalla que se destaca (debe aparecer en él). */
  emphasis: z.string().nullable(),
  /**
   * Elementos del componente (ver ITEM_RULES): pasos, mensajes, etapas, citas, nodos…
   * En split-screen y timeline cada elemento lleva dos partes separadas por «|».
   */
  items: z.array(z.string().trim().min(1).max(56)).max(6),
  /** Valores numéricos alineados con items (bar-chart, funnel). Requieren fuente. */
  series: z.array(z.number()).max(6).default([]),
  /** Cifra para counter (0-100 para progress). */
  value: z.number().nullable(),
  prefix: z.string().max(4).nullable(),
  suffix: z.string().max(8).nullable(),
  /** Rótulo bajo la cifra. */
  label: z.string().max(48).nullable(),
  /** Fuente verificable de cualquier dato numérico (obligatoria en counter/progress). */
  source: z.string().max(80).nullable(),
  /** Búsqueda de imagen de stock en inglés (photo-focus). */
  assetQuery: z.string().max(60).nullable(),
});
export type Visual = z.infer<typeof VisualSchema>;

export const SceneSchema = z
  .object({
    id: z.string().regex(/^s\d+$/),
    /** Duración objetivo; la real la fija la narración sintetizada. */
    durationSec: z.number().min(1.5).max(12),
    /** Duración mínima fijada en el editor (s). La escena dura lo que su narración o esto, lo que sea mayor. */
    minDurationSec: z.number().min(1.5).max(15).nullable().default(null),
    narration: z.string().trim().min(3).max(320),
    onScreenText: z.string().trim().min(1).max(70),
    composition: CompositionSchema,
    /** Escena en negativo (fondo oscuro): da ritmo y marca cambios de sección. */
    inverted: z.boolean().default(false),
    visual: VisualSchema,
    camera: CameraSchema,
    transition: TransitionSchema,
    sfx: SfxSchema,
  })
  .superRefine((s, ctx) => {
    const issue = (message: string, path: (string | number)[]) => ctx.addIssue({ code: 'custom', message, path });
    if (words(s.onScreenText) > 9) issue(`Texto en pantalla demasiado largo (${words(s.onScreenText)} palabras, máx. 9)`, ['onScreenText']);
    const v = s.visual;
    if (v.emphasis && !s.onScreenText.toLowerCase().includes(v.emphasis.toLowerCase())) issue('emphasis debe aparecer en onScreenText', ['visual', 'emphasis']);
    if (s.composition === 'counter' || s.composition === 'progress') {
      if (v.value === null) issue(`${s.composition} requiere value`, ['visual', 'value']);
      if (!v.source) issue('Toda cifra necesita una fuente verificable (visual.source)', ['visual', 'source']);
      if (s.composition === 'progress' && v.value !== null && (v.value < 0 || v.value > 100)) issue('progress usa value entre 0 y 100', ['visual', 'value']);
    }
    const rule = ITEM_RULES[s.composition];
    if (rule) {
      if (v.items.length < rule.min || v.items.length > rule.max) issue(`${s.composition} requiere de ${rule.min} a ${rule.max} items`, ['visual', 'items']);
      v.items.forEach((it, k) => {
        const parts = rule.pair ? it.split('|') : [it];
        if (rule.pair && (parts.length !== 2 || !parts[0]!.trim() || !parts[1]!.trim())) issue(`${s.composition}: el elemento ${k + 1} debe tener dos partes «a|b»`, ['visual', 'items', k]);
        if (parts.some((x) => x.trim().length > rule.chars)) issue(`${s.composition}: el elemento ${k + 1} es demasiado largo (máx. ${rule.chars} caracteres por parte)`, ['visual', 'items', k]);
      });
    }
    if (v.series.length > 0) {
      if (v.series.length !== v.items.length) issue('series debe tener un valor por elemento', ['visual', 'series']);
      if (!v.source) issue('Toda cifra necesita una fuente verificable (visual.source)', ['visual', 'source']);
    }
    if (s.composition === 'bar-chart' && v.series.length === 0) issue('bar-chart requiere series', ['visual', 'series']);
    if (s.composition === 'split-screen' && (!v.label || v.label.split('|').length !== 2)) issue('split-screen requiere label con dos encabezados «A|B»', ['visual', 'label']);
    if (s.composition === 'end-card' && !v.label) issue('end-card requiere label (nombre de la marca)', ['visual', 'label']);
    if (s.composition === 'statement-close' && !v.label) issue('statement-close requiere label (nombre de la marca)', ['visual', 'label']);
    if (s.composition === 'query' && !(QUERY_MODES as readonly string[]).includes(v.label ?? '')) issue(`query requiere label con el modo: ${QUERY_MODES.join(', ')}`, ['visual', 'label']);
    if (s.composition === 'photo-focus' && !v.assetQuery) issue('photo-focus requiere assetQuery', ['visual', 'assetQuery']);
  });
export type Scene = z.infer<typeof SceneSchema>;

export const BriefSchema = z.object({
  objective: z.string().min(3),
  audience: z.string().min(3),
  keyMessage: z.string().min(3),
  tone: z.string().min(2),
});
export type Brief = z.infer<typeof BriefSchema>;

export const StoryboardSchema = z
  .object({
    version: z.literal(1),
    title: z.string().min(1).max(90),
    brief: BriefSchema,
    hook: z.string().min(3),
    style: StyleIdSchema,
    scenes: z.array(SceneSchema).min(3).max(14),
  })
  .superRefine((sb, ctx) => {
    const ids = new Set<string>();
    sb.scenes.forEach((s, i) => {
      if (ids.has(s.id)) ctx.addIssue({ code: 'custom', message: `id de escena duplicado: ${s.id}`, path: ['scenes', i, 'id'] });
      ids.add(s.id);
    });
    // Evitar plantillas repetitivas: no más de 2 composiciones iguales seguidas.
    for (let i = 2; i < sb.scenes.length; i++) {
      // La interfaz de consulta cuenta por modo: cada visualización es distinta
      const [a, b, c] = [sb.scenes[i - 2]!, sb.scenes[i - 1]!, sb.scenes[i]!].map((x) => (x.composition === 'query' ? `query:${x.visual.label}` : x.composition));
      if (a === b && b === c) {
        ctx.addIssue({ code: 'custom', message: `Tres escenas seguidas con ${c}: varía la composición`, path: ['scenes', i, 'composition'] });
      }
    }
  });
export type Storyboard = z.infer<typeof StoryboardSchema>;

/* ------------------------------------------------------------------ */
/* Línea de tiempo resuelta (entrada de la composición DirectorMain)   */
/* ------------------------------------------------------------------ */

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface TimedScene {
  scene: Scene;
  startFrame: number;
  durationInFrames: number;
  /** Frames de solapamiento con la escena siguiente (transición de entrada de la siguiente). */
  overlapOut: number;
  /** Ruta relativa (servidor local) de la imagen asignada, si hay. */
  /** `width`/`height` en px (si se conocen) permiten elegir sangre completa solo cuando la foto tiene resolución suficiente. */
  image: { file: string; credit: string; width?: number; height?: number } | null;
}

export interface DirectorTimeline {
  format: VideoFormat;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  style: StyleId;
  intensity: Intensity;
  language: 'es' | 'en';
  title: string;
  scenes: TimedScene[];
  /** Palabras con tiempos sobre la línea de tiempo final (subtítulos). */
  words: TimedWord[];
  subtitles: boolean;
}
