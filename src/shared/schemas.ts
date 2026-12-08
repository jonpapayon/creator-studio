import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Configuración de edición (editable por proyecto, sin tocar código)  */
/* ------------------------------------------------------------------ */

export const SubtitleStyleSchema = z.enum(['editorial', 'boxed', 'minimal']);
export type SubtitleStyle = z.infer<typeof SubtitleStyleSchema>;

export const RenderProfileSchema = z.enum(['preview', 'standard', 'high']);
export type RenderProfile = z.infer<typeof RenderProfileSchema>;

export const EditSettingsSchema = z.object({
  brand: z.string().default('jonatan-constantino'),
  language: z.string().default('es'),
  output: z
    .object({
      width: z.number().int().default(1080),
      height: z.number().int().default(1920),
      fps: z.number().int().default(30),
      profile: RenderProfileSchema.default('standard'),
    })
    .prefault({}),
  cuts: z
    .object({
      enabled: z.boolean().default(true),
      /** Umbral de silencio en dB RELATIVOS al nivel típico de la voz (adaptativo). */
      silenceThresholdDb: z.number().default(-30),
      /** Pausa mínima (s) para considerar recortarla. */
      minSilence: z.number().default(0.5),
      /** Pausa que se conserva (s) entre frases para mantener naturalidad. */
      keepPause: z.number().default(0.18),
      paddingBefore: z.number().default(0.08),
      paddingAfter: z.number().default(0.14),
      /** Duración mínima de un fragmento conservado (s). */
      minFragment: z.number().default(0.6),
      removeRepetitions: z.boolean().default(true),
      removeRetakes: z.boolean().default(true),
    })
    .prefault({}),
  zoom: z
    .object({
      enabled: z.boolean().default(true),
      emphasis: z.number().default(1.12),
      strong: z.number().default(1.18),
      /** Separación mínima entre cambios de encuadre (s). */
      minGap: z.number().default(2.5),
    })
    .prefault({}),
  broll: z
    .object({
      enabled: z.boolean().default(true),
      /** Fracción máxima del video cubierta por B-roll. */
      maxCoverage: z.number().default(0.35),
      minDuration: z.number().default(1.8),
      maxDuration: z.number().default(4.2),
      minGap: z.number().default(3),
      preferVideo: z.boolean().default(true),
    })
    .prefault({}),
  subtitles: z
    .object({
      enabled: z.boolean().default(true),
      style: SubtitleStyleSchema.default('editorial'),
      maxCharsPerLine: z.number().int().default(20),
      maxLines: z.number().int().min(1).max(2).default(2),
    })
    .prefault({}),
  graphics: z.object({ enabled: z.boolean().default(true) }).prefault({}),
  audio: z
    .object({
      targetLufs: z.number().default(-14),
      truePeakDb: z.number().default(-1.5),
      denoise: z.boolean().default(true),
      denoiseStrengthDb: z.number().default(10),
      eq: z.boolean().default(true),
      compression: z.boolean().default(true),
      music: z.boolean().default(true),
      /** Pista concreta de la biblioteca (id) o null para elegir automáticamente. */
      musicTrack: z.string().nullable().default(null),
      /** Nivel de la música bajo la voz (dB relativos a la voz). */
      musicUnderVoiceDb: z.number().default(-24),
      musicGapDb: z.number().default(-16),
      fadeIn: z.number().default(1.0),
      fadeOut: z.number().default(1.8),
    })
    .prefault({}),
  whisper: z
    .object({
      model: z.string().optional(),
      language: z.string().default('es'),
    })
    .prefault({}),
});
export type EditSettings = z.infer<typeof EditSettingsSchema>;

/* ------------------------------------------------------------------ */
/* project.json                                                        */
/* ------------------------------------------------------------------ */

export const STAGES = [
  'import',
  'analysis',
  'transcription',
  'stock',
  'editorial',
  'composition',
  'render',
  'export',
] as const;
export type StageName = (typeof STAGES)[number];

export const StageStateSchema = z.object({
  status: z.enum(['pending', 'running', 'done', 'failed', 'skipped']),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  message: z.string().optional(),
  warnings: z.array(z.string()).default([]),
});
export type StageState = z.infer<typeof StageStateSchema>;

export const SourceFileSchema = z.object({
  originalPath: z.string(),
  fileName: z.string(),
  sizeBytes: z.number(),
  durationSec: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  fps: z.number().optional(),
  videoCodec: z.string().optional(),
  hasAudio: z.boolean().optional(),
  rotation: z.number().optional(),
});
export type SourceFile = z.infer<typeof SourceFileSchema>;

export const CreditSchema = z.object({
  provider: z.string(),
  assetId: z.string(),
  kind: z.enum(['video', 'photo', 'music', 'document']),
  author: z.string(),
  authorUrl: z.string().optional(),
  sourceUrl: z.string(),
  license: z.string(),
  /** Atribución completa cuando la licencia la exige (CC BY). */
  attribution: z.string().optional(),
});
export type Credit = z.infer<typeof CreditSchema>;

export const ProjectStatusSchema = z.enum(['queued', 'processing', 'done', 'failed']);

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  status: ProjectStatusSchema,
  script: z.object({ path: z.string(), text: z.string() }).nullable().default(null),
  sources: z.array(SourceFileSchema),
  settings: EditSettingsSchema,
  stages: z.record(z.string(), StageStateSchema).default({}),
  stock: z
    .object({
      used: z.number().default(0),
      limitations: z.array(z.string()).default([]),
    })
    .prefault({}),
  credits: z.array(CreditSchema).default([]),
  result: z
    .object({
      file: z.string(),
      exportDir: z.string(),
      durationSec: z.number(),
      width: z.number(),
      height: z.number(),
      fps: z.number(),
      sizeBytes: z.number(),
      finishedAt: z.string(),
    })
    .nullable()
    .default(null),
  error: z.string().nullable().default(null),
});
export type Project = z.infer<typeof ProjectSchema>;

/* ------------------------------------------------------------------ */
/* Transcripción                                                       */
/* ------------------------------------------------------------------ */

export const WordSchema = z.object({
  text: z.string(),
  start: z.number(),
  end: z.number(),
  /** Probabilidad media de los tokens (0-1). */
  confidence: z.number(),
  /** Marcado como posible error de reconocimiento. */
  suspect: z.boolean().default(false),
  /** Texto original si fue corregido con el guion. */
  original: z.string().optional(),
});
export type Word = z.infer<typeof WordSchema>;

export const TranscriptSegmentSchema = z.object({
  id: z.number(),
  start: z.number(),
  end: z.number(),
  text: z.string(),
  words: z.array(WordSchema),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const TranscriptSchema = z.object({
  language: z.string(),
  model: z.string(),
  durationSec: z.number(),
  /** 'segment' = solo marcas de segmento; 'token' = offsets de token de whisper; 'token-aligned' = palabras alineadas a las islas de voz (energía). */
  timing: z.enum(['segment', 'token', 'token-aligned']),
  alignment: z.array(z.string()).default([]),
  segments: z.array(TranscriptSegmentSchema),
  suspectCount: z.number().default(0),
  scriptCorrections: z.number().default(0),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

/* ------------------------------------------------------------------ */
/* Edit Decision List (EDL)                                            */
/* Todos los tiempos en segundos sobre la línea de tiempo de SALIDA,   */
/* salvo srcStart/srcEnd que refieren al mezzanine.                    */
/* ------------------------------------------------------------------ */

export const CutSegmentSchema = z.object({
  id: z.string(),
  srcStart: z.number(),
  srcEnd: z.number(),
  outStart: z.number(),
  outEnd: z.number(),
});
export type CutSegment = z.infer<typeof CutSegmentSchema>;

export const RemovedRangeSchema = z.object({
  srcStart: z.number(),
  srcEnd: z.number(),
  reason: z.enum(['silence', 'repetition', 'retake', 'leading', 'trailing', 'short-fragment']),
  detail: z.string().optional(),
});
export type RemovedRange = z.infer<typeof RemovedRangeSchema>;

export const Point = z.object({ x: z.number(), y: z.number() });

export const CameraMoveSchema = z.object({
  id: z.string(),
  start: z.number(),
  end: z.number(),
  zoom: z.number(),
  /** Punto (0-1) que debe permanecer visible/centrado: normalmente el rostro. */
  anchor: Point,
  /** Duración de la interpolación de entrada (s). 0 = corte de encuadre (punch-in). */
  ease: z.number(),
  reason: z.string(),
});
export type CameraMove = z.infer<typeof CameraMoveSchema>;

export const BRollSchema = z.object({
  id: z.string(),
  start: z.number(),
  end: z.number(),
  kind: z.enum(['video', 'photo']),
  /** Ruta relativa al directorio del proyecto. */
  file: z.string(),
  width: z.number(),
  height: z.number(),
  /** Segundo del clip desde el que se reproduce. */
  clipOffset: z.number().default(0),
  layout: z.enum(['full', 'card']),
  concept: z.string(),
  query: z.string(),
  reason: z.string(),
  credit: z.object({ author: z.string(), provider: z.string() }),
});
export type BRoll = z.infer<typeof BRollSchema>;

export const GraphicTypeSchema = z.enum([
  'number',
  'comparison',
  'card',
  'label',
  'progress',
  'highlight',
  'arrow',
  'diagram',
  'title',
]);
export type GraphicType = z.infer<typeof GraphicTypeSchema>;

export const GraphicSchema = z.object({
  id: z.string(),
  start: z.number(),
  end: z.number(),
  type: GraphicTypeSchema,
  /** 'full' = tarjeta editorial a pantalla completa; 'top' = zona superior segura. */
  placement: z.enum(['full', 'top', 'center']),
  props: z.record(z.string(), z.unknown()),
  reason: z.string(),
});
export type Graphic = z.infer<typeof GraphicSchema>;

export const SubtitleWordSchema = z.object({
  text: z.string(),
  start: z.number(),
  end: z.number(),
  emphasis: z.boolean(),
});
export const SubtitleCueSchema = z.object({
  id: z.string(),
  start: z.number(),
  end: z.number(),
  lines: z.array(z.array(SubtitleWordSchema)),
});
export type SubtitleCue = z.infer<typeof SubtitleCueSchema>;

export const TransitionSchema = z.object({
  at: z.number(),
  type: z.enum(['cut', 'fade', 'slide']),
  duration: z.number(),
  reason: z.string(),
});
export type Transition = z.infer<typeof TransitionSchema>;

export const EdlSchema = z.object({
  version: z.literal(1),
  projectId: z.string(),
  generatedAt: z.string(),
  /** Hash de entradas: misma entrada + misma configuración = misma EDL. */
  inputHash: z.string(),
  brand: z.string(),
  output: z.object({
    width: z.number(),
    height: z.number(),
    fps: z.number(),
    durationSec: z.number(),
    durationInFrames: z.number(),
  }),
  source: z.object({
    file: z.string(),
    width: z.number(),
    height: z.number(),
    durationSec: z.number(),
    /** Encuadre base (0-1) para recortar a 9:16 conservando el rostro. */
    framing: Point,
    faceBox: z
      .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
      .nullable(),
  }),
  video: z.object({ segments: z.array(CutSegmentSchema), removed: z.array(RemovedRangeSchema) }),
  audio: z.object({
    voice: z.string(),
    segments: z.array(CutSegmentSchema),
    music: z
      .object({
        trackId: z.string(),
        file: z.string(),
        underVoiceDb: z.number(),
        gapDb: z.number(),
        fadeIn: z.number(),
        fadeOut: z.number(),
      })
      .nullable(),
    crossfadeMs: z.number(),
  }),
  camera: z.array(CameraMoveSchema),
  broll: z.array(BRollSchema),
  graphics: z.array(GraphicSchema),
  subtitles: z.object({
    style: SubtitleStyleSchema,
    /** Posición vertical del centro del bloque de subtítulos (0-1). */
    y: z.number(),
    cues: z.array(SubtitleCueSchema),
  }),
  transitions: z.array(TransitionSchema),
  credits: z.array(CreditSchema),
});
export type Edl = z.infer<typeof EdlSchema>;
