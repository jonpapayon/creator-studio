import { z } from 'zod';
import type { StyleSystem } from './director-styles';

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

/** Estilos integrados (sistemas de diseño completos en director-styles.ts). */
export const BUILTIN_STYLE_IDS = [
  'explainer-motion',
  'editorial-brutalist',
  'brutalist-signal',
  'digital-systems',
  'documentary',
  'swiss-editorial',
  'kinetic-type',
  'premium-commercial',
  'minimal',
  'retro-analog',
  'motion-3d',
  'creator',
  'experimental',
  'collage-mixed',
] as const;
export type BuiltinStyleId = (typeof BUILTIN_STYLE_IDS)[number];
/**
 * Id de estilo: uno integrado, uno personalizado («custom-…», guardado en library/styles) o «auto»
 * (en la petición: el Art Director propone la dirección creativa).
 */
export const StyleIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'Id de estilo no válido');
export type StyleId = string;

/** Dimensiones de un estilo que se pueden tomar de otro al combinarlos. */
export const STYLE_DIMENSIONS = ['palette', 'typography', 'layout', 'motion', 'transitions', 'texture', 'image', 'surfaces', 'captions', 'backdrop', 'rhythm', 'sound'] as const;
export type StyleDimension = (typeof STYLE_DIMENSIONS)[number];

/**
 * Dirección creativa: un estilo base, dimensiones tomadas de otros estilos (mezcla real: tipografía de uno,
 * movimiento de otro…), estilos secundarios que pueden usarse como «look» de escenas concretas y ajustes finos.
 */
export const DirectionSchema = z.object({
  base: StyleIdSchema,
  blend: z.array(z.object({ style: StyleIdSchema, dims: z.array(z.enum(STYLE_DIMENSIONS)).min(1) })).max(4).default([]),
  /** Estilos que el storyboard puede usar en escenas concretas (scene.look), p. ej. infografía dentro de un documental. */
  looks: z.array(StyleIdSchema).max(3).default([]),
  /** Ajustes finos de color y tipografía (colores #RRGGBB). */
  overrides: z
    .object({
      palette: z.object(Object.fromEntries(['background', 'surface', 'ink', 'muted', 'primary', 'accent', 'secondary', 'onPrimary'].map((k) => [k, z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()])) as Record<'background' | 'surface' | 'ink' | 'muted' | 'primary' | 'accent' | 'secondary' | 'onPrimary', z.ZodOptional<z.ZodString>>).optional(),
      displayFont: z.string().max(40).optional(),
      textFont: z.string().max(40).optional(),
    })
    .default({}),
  name: z.string().max(60).optional(),
  /** Por qué esta dirección (la escribe el Art Director o el usuario). */
  rationale: z.string().max(600).optional(),
});
export type Direction = z.infer<typeof DirectionSchema>;

export const IntensitySchema = z.enum(['low', 'medium', 'high']);
export type Intensity = z.infer<typeof IntensitySchema>;

/**
 * Concepto creativo del video (etapa previa al guion): la idea visual que da unidad a todas las escenas.
 * Lo propone el Concept Director (2–3 opciones) y lo elige el usuario o, en automático, la recomendada.
 */
export const ConceptSchema = z.object({
  title: z.string().min(2).max(80),
  /** Metáfora central que explica la idea (p. ej. «el negocio como un cerebro que olvida»). */
  metaphor: z.string().min(3).max(300),
  /** Motivo visual recurrente que atraviesa el video (forma, objeto, interfaz, gesto). */
  visualMotif: z.string().min(3).max(300),
  /** Arco narrativo en pocas palabras (p. ej. «problema invisible → revelación → sistema → pregunta final»). */
  arc: z.string().min(3).max(300),
  /** Componentes que encarnan la metáfora (de la biblioteca), en orden de importancia. */
  signatureComponents: z.array(z.string()).max(5).default([]),
  /** Plan de escenas en negativo (ritmo claro/oscuro). */
  rhythm: z.string().max(200).default(''),
  /** Por qué funciona para este público (para que el usuario elija con criterio). */
  why: z.string().max(300).default(''),
});
export type Concept = z.infer<typeof ConceptSchema>;

/** Campos opcionales de dirección de voz (ver shared/voice-direction.ts). */
export const VoiceDirectionFields = {
  preset: z.string().max(40).nullable().optional(),
  accent: z.enum(['es-MX', 'es-419', 'es-ES', 'en-US', 'en-GB']).optional(),
  personality: z.enum(['warm', 'expert', 'charismatic', 'calm', 'energetic', 'storyteller']).optional(),
  emotion: z.enum(['neutral', 'warm', 'enthusiastic', 'serious', 'intrigued', 'inspiring', 'empathetic']).optional(),
  formality: z.enum(['casual', 'neutral', 'formal']).optional(),
  narrationStyle: z.enum(['conversational', 'commercial', 'documentary', 'educational', 'storytelling', 'cinematic', 'social', 'authoritative']).optional(),
  model: z.string().regex(/^[\w.-]{1,60}$/).optional(),
  /** Tempo local en postproducción (no regenera la voz). */
  tempo: z.number().min(0.85).max(1.3).optional(),
};

export const PronunciationSchema = z.object({ from: z.string().trim().min(1).max(60), to: z.string().trim().min(1).max(80) });

export const SegmentOverrideSchema = z.object({
  take: z.number().int().min(0).max(999).nullable().optional(),
  pauseAfterMs: z.number().min(0).max(3000).nullable().optional(),
  emphasis: z.array(z.string().max(40)).max(4).nullable().optional(),
  emotion: z.enum(['neutral', 'warm', 'enthusiastic', 'serious', 'intrigued', 'inspiring', 'empathetic']).nullable().optional(),
  rate: z.number().min(0.85).max(1.15).nullable().optional(),
  energy: z.number().min(0).max(1).nullable().optional(),
});

export const VideoRequestSchema = z.object({
  prompt: z.string().trim().min(8, 'Describe la idea con al menos una frase.').max(8000),
  format: FormatSchema.default('9:16'),
  /** Duración objetivo (s). Cualquier valor de 10 a 120; la interfaz ofrece 15/30/45/60 como atajos. */
  durationSec: z.number().int('La duración va en segundos enteros').min(10, 'Mínimo 10 s').max(120, 'Máximo 120 s').default(30),
  /** Estilo base, «auto» (el Art Director propone una dirección) o uno personalizado. */
  style: StyleIdSchema.default('auto'),
  /** Dirección creativa completa (mezcla de estilos); si existe, manda sobre `style`. */
  direction: DirectionSchema.nullable().default(null),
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
      ...VoiceDirectionFields,
    })
    .default({ expressiveness: 0.6, intensity: 0.5, pauses: 'natural' }),
  /** Diccionario de pronunciación: cómo decir nombres, marcas o siglas (solo afecta a la voz, no a los subtítulos). */
  pronunciations: z.array(PronunciationSchema).max(100).default([]),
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
  /**
   * Origen de los efectos: synth = sintetizados (por defecto, como siempre) · auto = muestras de library/sfx
   * (npm run sfx:import) y sintetizado para los tipos que falten · library = solo biblioteca.
   */
  sfxMode: z.enum(['synth', 'auto', 'library']).default('synth'),
  /** Volumen de los efectos respecto a la voz (dB). */
  sfxVolumeDb: z.number().min(-36).max(-6).default(-18),
  /** Efectos sincronizados con los elementos de cada componente (notificaciones, mensajes, pasos…). */
  sfxCues: z.boolean().default(true),
  /** Volumen de la música bajo la voz (dB relativos a la voz). */
  musicUnderVoiceDb: z.number().min(-36).max(-12).default(-24),
  subtitles: z.boolean().default(true),
  /** El prompt trae el guion: la narración se usa palabra por palabra (no se reescribe). */
  verbatim: z.boolean().default(false),
  /** Concepto elegido por el usuario; null = el Director propone y usa el recomendado. */
  concept: ConceptSchema.nullable().default(null),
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
  'canvas',
  'line-chart',
  'map',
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
  canvas: 'Composición libre (capas)',
  'line-chart': 'Evolución con datos reales',
  map: 'Mapa con datos reales',
};
export type CompositionType = z.infer<typeof CompositionSchema>;

export const TransitionSchema = z.enum(['cut', 'fade', 'slide-up', 'wipe', 'zoom', 'iris', 'push', 'bars', 'flash', 'glitch', 'blur', 'flip', 'tear', 'film']);
export type TransitionType = z.infer<typeof TransitionSchema>;
export const CameraSchema = z.enum(['none', 'push-in', 'drift']);
export const SfxSchema = z.enum(['none', 'whoosh', 'pop', 'tick', 'notify', 'click', 'impact', 'rise', 'error']);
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

/* ------------------------------------------------------------------ */
/* Capas: piezas básicas animables para composiciones libres            */
/* ------------------------------------------------------------------ */

export const LAYER_TYPES = ['text', 'shape', 'icon', 'counter', 'connector', 'badge', 'card', 'particles', 'bar', 'image'] as const;
export const LayerAnimSchema = z.enum(['fade', 'rise', 'pop', 'draw', 'wipe', 'type', 'mask', 'none']);

/**
 * Una capa de una escena: caja en fracciones (0–1) del área libre de la escena (bajo el titular),
 * contenido según el tipo y momento de entrada atado a la voz (word) o a un instante (sec).
 * Todas las cifras de las capas son ilustrativas salvo que la escena traiga fuente.
 */
export const LayerSchema = z.object({
  type: z.enum(LAYER_TYPES),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.02).max(1),
  h: z.number().min(0.01).max(1),
  /** Texto (text, badge, card: título), etiqueta (counter, bar), icono (icon) o búsqueda en inglés (image). */
  text: z.string().max(80).default(''),
  /** Segunda línea (card), sufijo (counter) o forma (shape: rect, circle, ring, line, arrow). */
  detail: z.string().max(80).default(''),
  /** Valor numérico (counter: cifra final; bar: 0–100; particles: densidad 0–100). */
  value: z.number().nullable().default(null),
  /** Rol de color del estilo. */
  tone: z.enum(['ink', 'primary', 'accent', 'muted', 'surface']).default('ink'),
  /** Tamaño tipográfico relativo (text): s, m, l, xl. */
  size: z.enum(['s', 'm', 'l', 'xl']).default('m'),
  /** Conector: índices de las capas que une (desde/hasta). */
  from: z.number().int().nullable().default(null),
  to: z.number().int().nullable().default(null),
  enter: z.object({ anim: LayerAnimSchema.default('fade'), word: z.string().max(40).nullable().default(null), sec: z.number().min(0).max(30).nullable().default(null) }).default({ anim: 'fade', word: null, sec: null }),
  /** Salida opcional (s desde el inicio de la escena). */
  exitSec: z.number().min(0).max(30).nullable().default(null),
  /** Movimiento continuo sutil mientras está en pantalla. */
  loop: z.enum(['none', 'float', 'pulse', 'spin', 'drift']).default('none'),
  sfx: z.enum(['none', 'pop', 'tick', 'click', 'notify', 'whoosh', 'error']).default('none'),
});
export type Layer = z.infer<typeof LayerSchema>;

/**
 * Referencia a un indicador de una fuente de datos abierta. Se descarga una vez (data.json del proyecto) y la
 * composición lo dibuja con su fuente y licencia; nunca se escriben cifras a mano.
 *  owid: indicator = slug del gráfico (ourworldindata.org/grapher/<slug>) · worldbank: código del indicador (NY.GDP.PCAP.CD)
 *  entities: códigos ISO 3166-1 alfa-3 (MEX, USA) o agregados (OWID_WRL = mundo; WLD en World Bank)
 */
export const DataRefSchema = z.object({
  provider: z.enum(['owid', 'worldbank']),
  indicator: z.string().trim().min(2).max(120),
  entities: z.array(z.string().trim().min(2).max(12)).min(1).max(6),
  from: z.number().int().min(1700).max(2100).nullable().default(null),
  to: z.number().int().min(1700).max(2100).nullable().default(null),
});
export type DataRef = z.infer<typeof DataRefSchema>;

/** Datos ya descargados de una escena (en la línea de tiempo). */
export interface SceneData {
  provider: DataRef['provider'];
  indicator: string;
  title: string;
  unit: string | null;
  series: Array<{ code: string; name: string; points: Array<{ x: number; y: number }> }>;
  /** Cita corta para el rótulo («Our World in Data · Banco Mundial (WDI)»). */
  source: string;
  sourceUrl: string;
  license: string;
  retrievedAt: string;
}

/**
 * Motivo persistente del concepto: un elemento que atraviesa todo el video en la franja superior
 * (contador, reloj, etiqueta, línea de progreso, puntos) y cambia de estado por escena.
 */
export const MotifSchema = z.object({
  kind: z.enum(['counter', 'clock', 'tag', 'progress', 'dots']),
  /** Estado por escena (id → texto/valor). Escenas sin entrada heredan el anterior. */
  states: z.record(z.string(), z.string().max(24)).default({}),
  position: z.enum(['top-right', 'top-left']).default('top-right'),
  /** Escenas donde el motivo se oculta (p. ej. el cierre). */
  hideIn: z.array(z.string()).default([]),
});
export type Motif = z.infer<typeof MotifSchema>;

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
  /** Datos reales de una fuente abierta (line-chart, map; también bar-chart y counter): las cifras salen de aquí, no del guion. */
  data: DataRefSchema.nullable().default(null),
  /** Recurso de stock: foto (null, como siempre) o video (clip recortado, sin audio, al ritmo de la escena). */
  media: z.enum(['photo', 'video']).nullable().default(null),
});
export type Visual = z.infer<typeof VisualSchema>;

/**
 * Puesta en escena (opcional, por escena): decisiones de encuadre que no dependen del componente.
 *  backdrop: auto = el fondo decorativo se retira tras el titular y se atenúa bajo el contenido · full = sin retirar
 *            (comportamiento anterior) · quiet = atenuado en todo el cuadro · off = fondo liso.
 *  anchor:   altura del bloque en el cuadro vertical (top = como siempre; center/bottom = más abajo, más aire arriba).
 *  headline: none = la imagen habla sola (el texto sigue en el storyboard para calidad y accesibilidad).
 *  hold:     quietud deliberada: sin cámara, sin flotación ni golpes de zoom.
 *  type:     tipografía como imagen en kinetic-title (giant/stack, componente TypePoster).
 */
export const StagingSchema = z.object({
  backdrop: z.enum(['auto', 'full', 'quiet', 'off']).default('auto'),
  anchor: z.enum(['top', 'center', 'bottom']).default('top'),
  headline: z.enum(['show', 'none']).default('show'),
  hold: z.boolean().default(false),
  /** Tratamiento tipográfico de kinetic-title: style = el del estilo · giant = palabra a sangre · stack = una palabra por línea. */
  type: z.enum(['style', 'giant', 'stack']).default('style'),
});
export type Staging = z.infer<typeof StagingSchema>;
export const DEFAULT_STAGING: Staging = { backdrop: 'auto', anchor: 'top', headline: 'show', hold: false, type: 'style' };

/** Tratamiento creativo del video (storyboard primero): la idea antes que las escenas. */
export const TreatmentSchema = z.object({
  /** Idea central en una frase. */
  idea: z.string().min(3).max(240),
  /** Gancho emocional/intelectual. */
  hook: z.string().min(3).max(240),
  /** Concepto visual y metáfora que lo encarna. */
  concept: z.string().min(3).max(400),
  /** Por qué esta dirección y no otra (y en qué se diferencia de los videos recientes). */
  rationale: z.string().max(400).default(''),
  /** Referencias de docs/creative/references (p. ej. «tipografia: titular anclado abajo»). */
  references: z.array(z.string().max(120)).max(12).default([]),
});
export type Treatment = z.infer<typeof TreatmentSchema>;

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
    /** Capas adicionales (canvas: la composición entera; resto: superpuestas en la franja libre). */
    layers: z.array(LayerSchema).max(14).default([]),
    /** Ajuste fino de las apariciones del componente (s, ± respecto a la voz). */
    cueShift: z.number().min(-2).max(2).default(0),
    /** Toma de voz (cambia la variación de la síntesis de esta escena). */
    voiceTake: z.number().int().min(0).max(20).default(0),
    /** Ajustes por frase del editor de narración (índice = posición de la frase en la escena). */
    voiceSegments: z.array(SegmentOverrideSchema.nullable()).max(16).default([]),
    /** Estilo secundario de la dirección para esta escena (uno de direction.looks); null = estilo principal. */
    look: StyleIdSchema.nullable().default(null),
    /** Para qué sirve esta escena en el relato (storyboard primero). */
    purpose: z.string().max(200).nullable().default(null),
    /** Puesta en escena (fondo, anclaje, titular, quietud); null = valores por defecto. */
    staging: StagingSchema.nullable().default(null),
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
      if (!v.source && !v.data) issue('Toda cifra necesita una fuente verificable (visual.source o visual.data)', ['visual', 'source']);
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
      if (!v.source && !v.data) issue('Toda cifra necesita una fuente verificable (visual.source o visual.data)', ['visual', 'source']);
    }
    if (s.composition === 'bar-chart' && v.series.length === 0 && !v.data) issue('bar-chart requiere series o data', ['visual', 'series']);
    if ((s.composition === 'line-chart' || s.composition === 'map') && !v.data) issue(`${s.composition} requiere visual.data (fuente abierta: owid o worldbank)`, ['visual', 'data']);
    if (s.composition === 'split-screen' && (!v.label || v.label.split('|').length !== 2)) issue('split-screen requiere label con dos encabezados «A|B»', ['visual', 'label']);
    if (s.composition === 'end-card' && !v.label) issue('end-card requiere label (nombre de la marca)', ['visual', 'label']);
    if (s.composition === 'statement-close' && !v.label) issue('statement-close requiere label (nombre de la marca)', ['visual', 'label']);
    if (s.composition === 'query' && !(QUERY_MODES as readonly string[]).includes(v.label ?? '')) issue(`query requiere label con el modo: ${QUERY_MODES.join(', ')}`, ['visual', 'label']);
    if (s.composition === 'photo-focus' && !v.assetQuery) issue('photo-focus requiere assetQuery', ['visual', 'assetQuery']);
    if (s.composition === 'canvas' && s.layers.length < 2) issue('canvas requiere al menos 2 capas', ['layers']);
    s.layers.forEach((l, k) => {
      if (l.x + l.w > 1.001 || l.y + l.h > 1.001) issue(`La capa ${k + 1} se sale del área (x+w y y+h deben ser ≤ 1)`, ['layers', k]);
      if (l.type === 'connector' && (l.from === null || l.to === null || l.from >= s.layers.length || l.to >= s.layers.length)) issue(`El conector ${k + 1} necesita from/to válidos`, ['layers', k]);
      if (['text', 'badge', 'card', 'icon'].includes(l.type) && !l.text.trim()) issue(`La capa ${k + 1} (${l.type}) necesita text`, ['layers', k]);
    });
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
    /** Dirección creativa (mezcla de estilos y looks por escena); null = solo `style`. */
    direction: DirectionSchema.nullable().default(null),
    /** Motivo persistente del concepto (opcional). */
    motif: MotifSchema.nullable().default(null),
    /** Tratamiento creativo (idea, gancho, concepto, referencias); opcional. */
    treatment: TreatmentSchema.nullable().default(null),
    scenes: z.array(SceneSchema).min(3).max(24),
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
  image: { file: string; credit: string; width?: number; height?: number; video?: { durationSec: number }; /** Rótulo del crédito («Documento»); por defecto Foto/Video. */ label?: string } | null;
  /** Datos abiertos de la escena (line-chart, map…), con su fuente y licencia. */
  data?: SceneData | null;
}

export interface DirectorTimeline {
  format: VideoFormat;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  style: StyleId;
  /**
   * Sistemas de diseño ya resueltos (estilo principal, mezclas y looks por escena), para que la composición
   * no dependa del registro de estilos (personalizados incluidos). Clave: `style` o el id del look.
   */
  styles?: Record<string, StyleSystem>;
  intensity: Intensity;
  language: 'es' | 'en';
  title: string;
  scenes: TimedScene[];
  /** Palabras con tiempos sobre la línea de tiempo final (subtítulos). */
  words: TimedWord[];
  subtitles: boolean;
  /** Motivo persistente del concepto. */
  motif?: Motif | null;
}
