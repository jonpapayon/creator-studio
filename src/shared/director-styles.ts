import { COMPOSITIONS, type CompositionType, type Direction, type Intensity, type StyleDimension, type StyleId, type TransitionType } from './storyboard';
import { EXTENDED_STYLES, EXTRA_FONTS, FONT_STACKS } from './styles-extended';

export { EXTRA_FONTS, FONT_STACKS };

/** Orden de preferencia completo: las indicadas primero y el resto de la biblioteca después. */
const order = (first: CompositionType[]): CompositionType[] => [...first, ...COMPOSITIONS.filter((c) => !first.includes(c))];

/**
 * Sistemas de diseño del AI Video Director.
 * Datos puros (sin React ni Node): los usan tanto la composición de Remotion como el generador de storyboard.
 * Cada estilo define, además de paleta y tipografía, cómo se tratan las superficies, las imágenes,
 * el movimiento, los subtítulos y la decoración: los componentes leen estos tokens en lugar de ramificar por id.
 */
export interface StyleSystem {
  id: StyleId;
  name: string;
  /** Dirección creativa a la que pertenece (agrupa estilos en la interfaz y en el Art Director). */
  family: string;
  /** Para qué funciona mejor (lo lee el Art Director al recomendar). */
  bestFor: string;
  /** Descripción breve para la interfaz. */
  description: string;
  palette: {
    background: string;
    surface: string;
    ink: string;
    muted: string;
    primary: string;
    accent: string;
    secondary: string;
    onPrimary: string;
  };
  fonts: {
    display: string;
    text: string;
    /** Etiquetas, fuentes de datos, índices. */
    label: string;
    /** Cifras grandes (contadores, porcentajes). */
    numeric: string;
    displayWeight: number;
    textWeight: number;
    /** Fuente alternativa para el énfasis «swap» (p. ej. serif cursiva dentro de un titular sans). */
    swap?: string;
  };
  /** Radio de esquinas de tarjetas/imágenes (px a 1080 de ancho). */
  radius: number;
  /**
   * Movimiento:
   * - spring: resorte con ligero rebote · snap: golpe seco sin rebote
   * - steps: avance cuantizado (digital) · smooth: fundido largo y pausado
   */
  motion: { kind: 'spring' | 'snap' | 'steps' | 'smooth' | 'elastic' | 'glide' | 'stop' | 'glitch'; enterSec: number; staggerFrames: number; damping: number };
  type: {
    transform: 'none' | 'uppercase';
    /** Interletrado del titular (em). */
    tracking: number;
    lineHeight: number;
    /** Tratamiento de la expresión destacada. */
    emphasis: 'marker' | 'block' | 'glow' | 'italic' | 'underline' | 'outline' | 'swap' | 'highlight';
  };
  /** Tarjetas, nodos y barras. */
  surface: { kind: 'card' | 'outline' | 'hud' | 'rule' | 'glass' | 'paper' | 'flat'; stroke: number };
  /**
   * Imagen: marco, filtro CSS y tratamiento (duotono con dos colores, semitono, recorte con borde de papel,
   * impresión con registro desplazado o grano).
   */
  image: { frame: 'card' | 'hard' | 'hud' | 'bleed'; filter: string; treatment: 'none' | 'duotone' | 'halftone' | 'cutout' | 'print' | 'grain'; duotone?: [string, string] };
  captions: 'pill' | 'block' | 'terminal' | 'lower' | 'creator' | 'minimal' | 'editorial' | 'tape';
  backdrop: 'shapes' | 'grid' | 'tech' | 'film' | 'swiss' | 'void' | 'premium' | 'retro' | 'stage' | 'paper' | 'creator' | 'experimental';
  /**
   * Composición: alineación y escala del titular, márgenes (multiplicador), desplazamiento vertical del
   * contenido (fracción del área), densidad de información y tipo de rejilla.
   */
  layout: { align: 'left' | 'center'; headlineScale: number; margin: number; offsetY: number; density: 'sparse' | 'balanced' | 'dense'; grid: 'columns' | 'asymmetric' | 'centered' | 'free' };
  /** Textura superpuesta a todo el cuadro (0–1). */
  texture: { kind: 'none' | 'grain' | 'paper' | 'halftone' | 'scanlines' | 'vhs' | 'riso'; amount: number };
  /** Profundidad: plano, capas con paralaje o escena 3D (perspectiva, órbita de cámara y volumen tipográfico). */
  depth: 'flat' | 'layered' | '3d';
  /** Cámara en reposo y golpe de zoom en la palabra destacada (estilo creador). */
  camera: { idle: 'none' | 'float' | 'handheld' | 'orbit'; punch: boolean };
  /** Ritmo de edición: tempo de las pausas y duración típica de plano (s). */
  rhythm: { pace: 'slow' | 'measured' | 'brisk' | 'rapid'; shotSec: [number, number] };
  /** Carácter de los efectos de sonido (sfx.ts) y ajuste de nivel (dB). */
  sfx: { character: 'clean' | 'punchy' | 'analog' | 'glitch' | 'soft'; levelDb: number };
  /** Transiciones permitidas, con la de uso preferente primero. */
  transitions: TransitionType[];
  /** Duración de transición (frames a 30 fps). */
  transitionFrames: number;
  /** Composiciones que mejor encajan con el estilo. */
  preferred: CompositionType[];
  /** Guía para el modelo: jerarquía, ritmo, tratamiento de imagen. */
  guide: string;
  /** Paleta de las escenas en negativo (scene.inverted). Si falta, se invierten fondo y tinta. */
  inverted?: Partial<StyleSystem['palette']>;
  /**
   * Banda sonora sintetizada del estilo (music-synth.ts) y estado de ánimo para elegir pista en library/music.
   * kit: pulse = electrónica minimalista con bombo · pluck = pizzicato luminoso · grid = secuencia digital · ambient = pads lentos.
   */
  sound: { bpm: number; root: number; mode: 'major' | 'minor' | 'dorian'; kit: 'pulse' | 'pluck' | 'grid' | 'ambient' | 'tape' | 'piano' | 'cinematic' | 'glitch' | 'bounce'; moods: string[] };
}

const INTER = "'Inter', -apple-system, Helvetica, Arial, sans-serif";
const GROTESK = "'Space Grotesk', 'Inter', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', Menlo, monospace";
const SERIF = "'DM Serif Display', Georgia, serif";

/** Fuentes que necesita la composición (se cargan todas: son ~250 KB en total). */
export const DIRECTOR_FONT_FILES: Array<{ family: string; weight: number; style?: 'italic'; file: string }> = [
  ...[400, 600, 700, 800].map((w) => ({ family: 'Inter', weight: w, file: `fonts/inter-${w}.woff2` })),
  ...[500, 700].map((w) => ({ family: 'Space Grotesk', weight: w, file: `fonts/space-grotesk-${w}.woff2` })),
  ...[400, 700].map((w) => ({ family: 'JetBrains Mono', weight: w, file: `fonts/jetbrains-mono-${w}.woff2` })),
  { family: 'DM Serif Display', weight: 400, file: 'fonts/dm-serif-display-400.woff2' },
  { family: 'DM Serif Display', weight: 400, style: 'italic', file: 'fonts/dm-serif-display-400-italic.woff2' },
  { family: 'Inter', weight: 300, file: 'fonts/inter-300.woff2' },
  { family: 'Anton', weight: 400, file: 'fonts/anton-400.woff2' },
  ...[300, 600].map((w) => ({ family: 'Fraunces', weight: w, file: `fonts/fraunces-${w}.woff2` })),
  ...[400, 600].map((w) => ({ family: 'Fraunces', weight: w, style: 'italic' as const, file: `fonts/fraunces-${w}-italic.woff2` })),
  ...[700, 800].map((w) => ({ family: 'Syne', weight: w, file: `fonts/syne-${w}.woff2` })),
  ...[400, 700].map((w) => ({ family: 'Space Mono', weight: w, file: `fonts/space-mono-${w}.woff2` })),
  ...[500, 800].map((w) => ({ family: 'Unbounded', weight: w, file: `fonts/unbounded-${w}.woff2` })),
  ...EXTRA_FONTS.flatMap((f) => [
    ...f.weights.map((w) => ({ family: f.family, weight: w, file: `fonts/${f.slug}-${w}.woff2` })),
    ...(f.italics ?? []).map((w) => ({ family: f.family, weight: w, style: 'italic' as const, file: `fonts/${f.slug}-${w}-italic.woff2` })),
  ]),
];

/** Familias que usa un estilo (para cargar solo las fuentes necesarias). */
export function styleFontFamilies(style: StyleSystem): string[] {
  const fam = (css: string) => css.split(',')[0]!.replace(/['"]/g, '').trim();
  return [...new Set([style.fonts.display, style.fonts.text, style.fonts.label, style.fonts.numeric, style.fonts.swap ?? ''].filter(Boolean).map(fam))];
}

const LEGACY_STYLES: Record<string, StyleSystem> = {
  'explainer-motion': {
    id: 'explainer-motion',
    name: 'Explainer Motion',
    description: 'Lienzo cálido, titulares gruesos, azul eléctrico y acento ámbar. Claro, amable y con ritmo.',
    palette: {
      background: '#F3EFE6',
      surface: '#FFFFFF',
      ink: '#15171C',
      muted: '#7B8089',
      primary: '#2F55F4',
      accent: '#FFB23F',
      secondary: '#FF5E57',
      onPrimary: '#FFFFFF',
    },
    fonts: { display: INTER, text: INTER, label: INTER, numeric: INTER, displayWeight: 800, textWeight: 600 },
    radius: 40,
    motion: { kind: 'spring', enterSec: 0.5, staggerFrames: 4, damping: 18 },
    type: { transform: 'none', tracking: -0.035, lineHeight: 1.02, emphasis: 'marker' },
    surface: { kind: 'card', stroke: 5 },
    image: { frame: 'card', filter: 'none', treatment: 'none' },
    captions: 'pill',
    backdrop: 'shapes',
    transitions: ['slide-up', 'wipe', 'fade', 'cut', 'zoom', 'iris', 'push'],
    transitionFrames: 9,
    preferred: order(['kinetic-title', 'process', 'counter', 'checklist', 'flow', 'chat', 'bar-chart', 'split-screen', 'photo-focus', 'progress']),
    sound: { bpm: 104, root: 62, mode: 'major', kit: 'pluck', moods: ['alegre', 'optimista', 'upbeat', 'happy', 'corporativo'] },
    family: 'Infografía educativa',
    bestFor: 'explicar procesos, conceptos y datos a público general; tutoriales, educación, producto explicado con calma',
    layout: { align: 'left', headlineScale: 1, margin: 1, offsetY: 0, density: 'balanced', grid: 'columns' },
    texture: { kind: 'none', amount: 0 },
    depth: 'layered',
    camera: { idle: 'none', punch: false },
    rhythm: { pace: 'brisk', shotSec: [3, 5] },
    sfx: { character: 'clean', levelDb: 0 },
    guide: `Explainer Motion: warm off-white canvas, ink-black heavy sans headlines, one electric-blue primary and an amber accent used only for the emphasised word or key shape.
Hierarchy: one dominant element per scene (a headline OR a number OR a diagram), supporting text much smaller. Generous negative space.
Rhythm: brisk; a new visual beat every 3–5 s; elements enter with springy, staggered motion and the camera keeps a slow push so nothing is static.
Images: rounded cards with soft shadow and gentle parallax, never full-bleed stock wallpaper.
Transitions: slide-up is the default; wipe to mark a change of section; fade only for the final scene; zoom only into the hook. Never the same non-cut transition three times in a row.`,
  },

  'editorial-brutalist': {
    id: 'editorial-brutalist',
    name: 'Editorial Brutalist',
    description: 'Tipografía masiva en mayúsculas, rejilla visible, bordes duros y un solo rojo de señal. Directo y contundente.',
    palette: {
      background: '#EFEDE8',
      surface: '#FFFFFF',
      ink: '#0B0B0B',
      muted: '#6E6A63',
      primary: '#FF3B1F',
      accent: '#0B0B0B',
      secondary: '#1E3BFF',
      onPrimary: '#0B0B0B',
    },
    fonts: { display: GROTESK, text: GROTESK, label: MONO, numeric: GROTESK, displayWeight: 700, textWeight: 500 },
    radius: 0,
    motion: { kind: 'snap', enterSec: 0.3, staggerFrames: 2, damping: 30 },
    type: { transform: 'uppercase', tracking: -0.038, lineHeight: 0.96, emphasis: 'block' },
    surface: { kind: 'outline', stroke: 6 },
    image: { frame: 'hard', filter: 'grayscale(1) contrast(1.35) brightness(1.02)', treatment: 'print' },
    captions: 'block',
    backdrop: 'grid',
    transitions: ['cut', 'wipe', 'slide-up', 'bars', 'push'],
    transitionFrames: 6,
    preferred: order(['kinetic-title', 'counter', 'split-screen', 'checklist', 'notifications', 'process', 'funnel', 'collage', 'progress', 'photo-focus']),
    sound: { bpm: 118, root: 57, mode: 'minor', kit: 'pulse', moods: ['energia', 'energético', 'electronica', 'minimal', 'urbano'] },
    family: 'Brutalismo contemporáneo',
    bestFor: 'mensajes contundentes, opinión, denuncia, marcas con carácter; afirmaciones cortas y cifras grandes',
    layout: { align: 'left', headlineScale: 1.08, margin: 1, offsetY: 0, density: 'balanced', grid: 'columns' },
    texture: { kind: 'paper', amount: 0.25 },
    depth: 'flat',
    camera: { idle: 'none', punch: false },
    rhythm: { pace: 'rapid', shotSec: [2, 4] },
    sfx: { character: 'punchy', levelDb: 1 },
    guide: `Editorial Brutalist: newsprint off-white, pure black, ONE signal red-orange used as solid blocks (never gradients). Space Grotesk bold, ALL CAPS, very tight tracking, lines stacked like a newspaper front page; a visible grid, thick 6 px rules and a big scene index number.
Hierarchy: the headline IS the image — short, blunt statements (3–6 words work best), the emphasised word becomes a red block. Numbers huge and flat.
Rhythm: fast and percussive; hard cuts dominate, elements slam in with no bounce; one idea per scene.
Images: black-and-white, high contrast, hard black frame with offset shadow; use them sparingly (at most one or two photo scenes).
Transitions: cut is the default; wipe to change section; slide-up at most once. No fades, no zooms.`,
    inverted: { background: '#0B0B0B', surface: '#1A1A1A', ink: '#EFEDE8', muted: '#A39E95', accent: '#EFEDE8' },
  },

  'brutalist-signal': {
    id: 'brutalist-signal',
    name: 'Brutalist Signal',
    description: 'Crema y carbón con naranja intenso y amarillo ácido. Titulares masivos, composición asimétrica, escenas en negativo.',
    palette: {
      background: '#F1EADB',
      surface: '#FBF7EE',
      ink: '#1B1A17',
      muted: '#6F685B',
      primary: '#FF5A1F',
      accent: '#DFFF3B',
      secondary: '#1B1A17',
      onPrimary: '#1B1A17',
    },
    inverted: { background: '#1B1A17', surface: '#262420', ink: '#F1EADB', muted: '#A69E8E', accent: '#DFFF3B', secondary: '#F1EADB' },
    fonts: { display: GROTESK, text: GROTESK, label: MONO, numeric: GROTESK, displayWeight: 700, textWeight: 500 },
    radius: 0,
    motion: { kind: 'snap', enterSec: 0.32, staggerFrames: 2, damping: 30 },
    type: { transform: 'uppercase', tracking: -0.04, lineHeight: 0.95, emphasis: 'block' },
    surface: { kind: 'outline', stroke: 6 },
    image: { frame: 'hard', filter: 'grayscale(1) contrast(1.3) brightness(1.04)', treatment: 'halftone' },
    captions: 'block',
    backdrop: 'grid',
    transitions: ['cut', 'wipe', 'slide-up', 'bars', 'push'],
    transitionFrames: 6,
    preferred: order(['kinetic-title', 'notifications', 'chat', 'funnel', 'split-screen', 'flow', 'calendar', 'counter', 'checklist', 'end-card']),
    sound: { bpm: 120, root: 57, mode: 'minor', kit: 'pulse', moods: ['energia', 'energético', 'electronica', 'minimal', 'urbano'] },
    family: 'Brutalismo contemporáneo',
    bestFor: 'pymes y servicios, problemas de negocio con interfaces (chat, agenda, notificaciones), giros problema → solución',
    layout: { align: 'left', headlineScale: 1, margin: 1, offsetY: 0, density: 'balanced', grid: 'asymmetric' },
    texture: { kind: 'paper', amount: 0.2 },
    depth: 'flat',
    camera: { idle: 'none', punch: false },
    rhythm: { pace: 'brisk', shotSec: [3, 5] },
    sfx: { character: 'punchy', levelDb: 0 },
    guide: `Brutalist Signal: cream paper (#F1EADB) and charcoal (#1B1A17), with an intense orange (#FF5A1F) as the signal colour and an acid yellow (#DFFF3B) for highlights, badges and stickers. Space Grotesk bold ALL CAPS, very tight tracking, asymmetric layouts, a visible grid, thick 6 px rules, hard offset shadows. No gradients, no purple or blue tech clichés, no stock people.
Hierarchy: blunt 3–6 word headlines; the emphasised word becomes an orange block. Fictional interfaces (chat, notifications, calendar) drawn as flat outlined UI, diagrams as heavy geometry.
Rhythm: fast and percussive; alternate light scenes with charcoal scenes (inverted: true) to mark the turn from problem to solution and for the closing card; hard cuts and wipes; every scene keeps something moving.
Transitions: cut is the default; wipe to change section; slide-up at most once. No fades, no zooms.`,
  },

  'digital-systems': {
    id: 'digital-systems',
    name: 'Digital Systems',
    description: 'Modo oscuro, interfaz técnica, retícula de puntos, cifras monoespaciadas y acento menta. Preciso y analítico.',
    palette: {
      background: '#0A0E15',
      surface: '#111926',
      ink: '#E6EDF7',
      muted: '#6F7F96',
      primary: '#3DF5C4',
      accent: '#8B7CFF',
      secondary: '#FF4D6D',
      onPrimary: '#0A0E15',
    },
    fonts: { display: GROTESK, text: INTER, label: MONO, numeric: MONO, displayWeight: 700, textWeight: 600 },
    radius: 6,
    motion: { kind: 'steps', enterSec: 0.4, staggerFrames: 3, damping: 26 },
    type: { transform: 'none', tracking: -0.03, lineHeight: 1.04, emphasis: 'glow' },
    surface: { kind: 'hud', stroke: 2 },
    image: { frame: 'hud', filter: 'grayscale(0.55) contrast(1.15) brightness(0.85)', treatment: 'duotone', duotone: ['#0A0E15', '#3DF5C4'] },
    captions: 'terminal',
    backdrop: 'tech',
    transitions: ['wipe', 'cut', 'fade', 'bars'],
    transitionFrames: 8,
    preferred: order(['process', 'flow', 'counter', 'bar-chart', 'progress', 'timeline', 'kinetic-title', 'chat', 'checklist', 'photo-focus']),
    sound: { bpm: 112, root: 55, mode: 'dorian', kit: 'grid', moods: ['tecnologia', 'tech', 'electronica', 'futurista', 'digital'] },
    family: 'Tecnología y datos',
    bestFor: 'software, IA, automatización, análisis de datos, ciberseguridad; audiencias técnicas',
    layout: { align: 'left', headlineScale: 0.95, margin: 1, offsetY: 0, density: 'dense', grid: 'columns' },
    texture: { kind: 'scanlines', amount: 0.25 },
    depth: 'layered',
    camera: { idle: 'none', punch: false },
    rhythm: { pace: 'measured', shotSec: [3, 5] },
    sfx: { character: 'glitch', levelDb: -1 },
    guide: `Digital Systems: near-black navy canvas with a dot grid and a slow scan line, HUD corner brackets, thin 2 px outlines, mint primary with a violet accent; Space Grotesk headlines, JetBrains Mono for numbers, labels and sources.
Hierarchy: data first — counters, progress and process diagrams carry the story; headlines are precise and technical, never cute. Labels read like system readouts.
Rhythm: measured and exact; text decodes character by character, elements step in rather than bounce.
Images: desaturated, darkened, framed as a monitored feed (brackets, scan lines); never decorative wallpaper.
Transitions: wipe is the default (a scanning wipe); cut for quick data updates; fade only for the ending. No slide-up or zoom.`,
  },

  documentary: {
    id: 'documentary',
    name: 'Documentary',
    description: 'Fotografía protagonista a sangre, serif sobria, oscuro cálido y ritmo pausado. Narrativo y creíble.',
    palette: {
      background: '#14110D',
      surface: '#1F1A14',
      ink: '#F4EEE3',
      muted: '#A89E8E',
      primary: '#E5BD7A',
      accent: '#E5BD7A',
      secondary: '#B9563D',
      onPrimary: '#14110D',
    },
    fonts: { display: SERIF, text: INTER, label: INTER, numeric: SERIF, displayWeight: 400, textWeight: 600 },
    radius: 0,
    motion: { kind: 'smooth', enterSec: 0.9, staggerFrames: 6, damping: 30 },
    type: { transform: 'none', tracking: -0.01, lineHeight: 1.06, emphasis: 'italic' },
    surface: { kind: 'rule', stroke: 2 },
    image: { frame: 'bleed', filter: 'saturate(0.82) contrast(1.06) sepia(0.12)', treatment: 'grain' },
    captions: 'lower',
    backdrop: 'film',
    transitions: ['fade', 'cut', 'iris'],
    transitionFrames: 14,
    preferred: order(['photo-focus', 'kinetic-title', 'timeline', 'counter', 'collage', 'progress', 'process', 'checklist']),
    sound: { bpm: 72, root: 50, mode: 'minor', kit: 'ambient', moods: ['calma', 'emotivo', 'cinematic', 'cinematográfico', 'documental'] },
    family: 'Documental cinematográfico',
    bestFor: 'historias reales, lugares, personas, historia, naturaleza, temas sociales; tono sobrio y creíble',
    layout: { align: 'left', headlineScale: 0.92, margin: 1, offsetY: 0.08, density: 'sparse', grid: 'free' },
    texture: { kind: 'grain', amount: 0.35 },
    depth: 'layered',
    camera: { idle: 'float', punch: false },
    rhythm: { pace: 'slow', shotSec: [5, 8] },
    sfx: { character: 'soft', levelDb: -3 },
    guide: `Documentary: warm dark canvas, full-bleed photography with a slow Ken Burns, DM Serif Display headlines (emphasis in gold italics), thin hairline rules, a cinematic vignette.
Hierarchy: the photograph is the protagonist; on-screen text is a sober caption-like line (4–8 words), never shouting. Use photo-focus for at least a third of the scenes, with concrete, photographable assetQuery subjects (places, people at work, objects), not abstractions.
Rhythm: unhurried; long fades, slow drift, scenes breathe. Numbers appear as quiet, sourced facts.
Images: natural, slightly warm and desaturated, edge to edge with a dark gradient behind the text.
Transitions: fade is the default; cut for a deliberate change of place or time. No slides, wipes or zooms.`,
    // Negativo: papel cálido claro con tinta oscura; el dorado se oscurece para mantener el contraste
    inverted: { background: '#F2ECE0', surface: '#E8DFCF', ink: '#17130E', muted: '#6B604F', primary: '#8A5A16', accent: '#8A5A16', secondary: '#9A4630', onPrimary: '#F2ECE0' },
  },
};

/** Registro de estilos integrados (los personalizados viven en library/styles y se resuelven en el servidor). */
export const STYLES: Record<StyleId, StyleSystem> = { ...LEGACY_STYLES, ...EXTENDED_STYLES };

/** Estilo integrado por id; si no existe, el predeterminado (para timelines antiguos o ids desconocidos). */
export function builtinStyle(id: string | null | undefined): StyleSystem {
  return (id && STYLES[id]) || STYLES['explainer-motion']!;
}

/** Qué campos del sistema de diseño aporta cada dimensión al combinar estilos. */
const DIMENSION_FIELDS: Record<StyleDimension, Array<keyof StyleSystem>> = {
  palette: ['palette', 'inverted'],
  typography: ['fonts', 'type'],
  layout: ['layout'],
  motion: ['motion', 'camera', 'depth'],
  transitions: ['transitions', 'transitionFrames'],
  texture: ['texture'],
  image: ['image'],
  surfaces: ['surface', 'radius'],
  captions: ['captions'],
  backdrop: ['backdrop'],
  rhythm: ['rhythm'],
  sound: ['sound', 'sfx'],
};

export const DIMENSION_LABELS: Record<StyleDimension, string> = {
  palette: 'Paleta',
  typography: 'Tipografía',
  layout: 'Composición',
  motion: 'Movimiento y cámara',
  transitions: 'Transiciones',
  texture: 'Textura',
  image: 'Tratamiento de imagen',
  surfaces: 'Superficies',
  captions: 'Subtítulos',
  backdrop: 'Fondo',
  rhythm: 'Ritmo de edición',
  sound: 'Sonido',
};

/** Estilo de una línea de tiempo (o de un look de escena): usa los sistemas ya resueltos que viajan en ella. */
export function timelineStyle(t: { style: string; styles?: Record<string, StyleSystem> }, key?: string | null): StyleSystem {
  return (key ? t.styles?.[key] : undefined) ?? t.styles?.[t.style] ?? builtinStyle(key && STYLES[key] ? key : t.style);
}

/** ¿La dirección es solo un estilo, sin mezclas ni ajustes? */
export function isPlainDirection(d: Direction): boolean {
  return d.blend.length === 0 && !d.overrides.palette && !d.overrides.displayFont && !d.overrides.textFont;
}

/** Id estable de una dirección compuesta (para claves de caché y para la línea de tiempo). */
export function directionId(d: Direction): string {
  if (isPlainDirection(d)) return d.base;
  const key = JSON.stringify([d.base, d.blend, d.overrides]);
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return `mix-${(h >>> 0).toString(36)}`;
}

/**
 * Compone el sistema de diseño de una dirección: parte del estilo base y toma de cada estilo mezclado las
 * dimensiones indicadas (tipografía de uno, movimiento de otro…); después aplica los ajustes de color y fuente.
 * La guía para el storyboard explica la mezcla para que también cambie la composición, no solo el aspecto.
 */
export function composeDirection(d: Direction, lookup: (id: string) => StyleSystem | undefined = (id) => STYLES[id]): StyleSystem {
  const base = lookup(d.base) ?? builtinStyle(d.base);
  if (isPlainDirection(d)) return base;
  const out: StyleSystem = structuredClone(base);
  const notes: string[] = [];
  for (const b of d.blend) {
    const src = lookup(b.style);
    if (!src) continue;
    for (const dim of b.dims) for (const field of DIMENSION_FIELDS[dim]) (out as unknown as Record<string, unknown>)[field] = structuredClone(src[field]);
    notes.push(`From ${src.name} take its ${b.dims.join(', ')}:\n${src.guide}`);
  }
  const o = d.overrides;
  if (o.palette) out.palette = { ...out.palette, ...o.palette };
  const stack = (k?: string) => (k && k in FONT_STACKS ? FONT_STACKS[k as keyof typeof FONT_STACKS] : undefined);
  // Con una familia de la ampliación, el peso se ajusta al más cercano que existe (sin negritas sintéticas)
  const weightFor = (k: string | undefined, want: number) => {
    const f = EXTRA_FONTS.find((x) => x.key === k);
    return f ? f.weights.reduce((a, w) => (Math.abs(w - want) < Math.abs(a - want) ? w : a)) : want;
  };
  if (stack(o.displayFont)) out.fonts = { ...out.fonts, display: stack(o.displayFont)!, numeric: stack(o.displayFont)!, displayWeight: weightFor(o.displayFont, out.fonts.displayWeight) };
  if (stack(o.textFont)) out.fonts = { ...out.fonts, text: stack(o.textFont)!, textWeight: weightFor(o.textFont, out.fonts.textWeight) };
  out.id = directionId(d);
  out.name = d.name ?? [base.name, ...d.blend.map((b) => lookup(b.style)?.name ?? b.style)].join(' × ');
  out.family = 'Dirección combinada';
  out.guide = `${base.guide}\n\nThis is a COMBINED direction (base: ${base.name}). Keep the base's composition logic, but these dimensions come from other styles — let them change how scenes are built and edited, not only how they look.\n${notes.join('\n\n')}`;
  return out;
}

/** Transición efectiva: si el estilo no admite la elegida (p. ej. tras cambiar de estilo), usa la preferente. */
export function resolveTransition(style: StyleSystem, t: TransitionType): TransitionType {
  return style.transitions.includes(t) ? t : style.transitions[0]!;
}

/** Estilo de una escena en negativo: misma tipografía y movimiento, paleta invertida. */
export function invertStyle(style: StyleSystem): StyleSystem {
  const p = style.palette;
  const inv = style.inverted ?? { background: p.ink, ink: p.background, surface: p.ink, muted: p.muted };
  return { ...style, palette: { ...p, ...inv } };
}

/** Multiplicador de amplitud de movimiento según intensidad. */
export const INTENSITY_SCALE: Record<Intensity, number> = { low: 0.55, medium: 1, high: 1.45 };

/** Anchura media de carácter (em) de la familia del titular, para que las fuentes anchas no desborden. */
const CHAR_EM: Record<string, number> = { Unbounded: 0.84, Syne: 0.76, Anton: 0.47, Fraunces: 0.6, 'DM Serif Display': 0.55, Inter: 0.6, 'Space Grotesk': 0.62, ...Object.fromEntries(EXTRA_FONTS.map((f) => [f.family, f.charEm])) };
export function displayCharEm(style: StyleSystem): number {
  const fam = style.fonts.display.split(',')[0]!.replace(/['"]/g, '').trim();
  return (CHAR_EM[fam] ?? 0.62) * (style.type.transform === 'uppercase' ? 1.08 : 1);
}
/** Corrección de cuerpo por anchura de la tipografía (≈1 grotesca; <1 fuentes anchas; >1 condensadas). */
export function fontFit(style: StyleSystem): number {
  return Math.max(0.68, Math.min(1.25, 0.66 / displayCharEm(style)));
}
