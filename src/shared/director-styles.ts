import { COMPOSITIONS, type CompositionType, type Intensity, type StyleId, type TransitionType } from './storyboard';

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
  };
  /** Radio de esquinas de tarjetas/imágenes (px a 1080 de ancho). */
  radius: number;
  /**
   * Movimiento:
   * - spring: resorte con ligero rebote · snap: golpe seco sin rebote
   * - steps: avance cuantizado (digital) · smooth: fundido largo y pausado
   */
  motion: { kind: 'spring' | 'snap' | 'steps' | 'smooth'; enterSec: number; staggerFrames: number; damping: number };
  type: {
    transform: 'none' | 'uppercase';
    /** Interletrado del titular (em). */
    tracking: number;
    lineHeight: number;
    /** Tratamiento de la expresión destacada. */
    emphasis: 'marker' | 'block' | 'glow' | 'italic';
  };
  /** Tarjetas, nodos y barras. */
  surface: { kind: 'card' | 'outline' | 'hud' | 'rule'; stroke: number };
  image: { frame: 'card' | 'hard' | 'hud' | 'bleed'; filter: string };
  captions: 'pill' | 'block' | 'terminal' | 'lower';
  backdrop: 'shapes' | 'grid' | 'tech' | 'film';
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
  sound: { bpm: number; root: number; mode: 'major' | 'minor' | 'dorian'; kit: 'pulse' | 'pluck' | 'grid' | 'ambient'; moods: string[] };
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
];

export const STYLES: Record<StyleId, StyleSystem> = {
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
    image: { frame: 'card', filter: 'none' },
    captions: 'pill',
    backdrop: 'shapes',
    transitions: ['slide-up', 'wipe', 'fade', 'cut', 'zoom', 'iris', 'push'],
    transitionFrames: 9,
    preferred: order(['kinetic-title', 'process', 'counter', 'checklist', 'flow', 'chat', 'bar-chart', 'split-screen', 'photo-focus', 'progress']),
    sound: { bpm: 104, root: 62, mode: 'major', kit: 'pluck', moods: ['alegre', 'optimista', 'upbeat', 'happy', 'corporativo'] },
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
    image: { frame: 'hard', filter: 'grayscale(1) contrast(1.35) brightness(1.02)' },
    captions: 'block',
    backdrop: 'grid',
    transitions: ['cut', 'wipe', 'slide-up', 'bars', 'push'],
    transitionFrames: 6,
    preferred: order(['kinetic-title', 'counter', 'split-screen', 'checklist', 'notifications', 'process', 'funnel', 'collage', 'progress', 'photo-focus']),
    sound: { bpm: 118, root: 57, mode: 'minor', kit: 'pulse', moods: ['energia', 'energético', 'electronica', 'minimal', 'urbano'] },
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
    image: { frame: 'hard', filter: 'grayscale(1) contrast(1.3) brightness(1.04)' },
    captions: 'block',
    backdrop: 'grid',
    transitions: ['cut', 'wipe', 'slide-up', 'bars', 'push'],
    transitionFrames: 6,
    preferred: order(['kinetic-title', 'notifications', 'chat', 'funnel', 'split-screen', 'flow', 'calendar', 'counter', 'checklist', 'end-card']),
    sound: { bpm: 120, root: 57, mode: 'minor', kit: 'pulse', moods: ['energia', 'energético', 'electronica', 'minimal', 'urbano'] },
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
    image: { frame: 'hud', filter: 'grayscale(0.55) contrast(1.15) brightness(0.85)' },
    captions: 'terminal',
    backdrop: 'tech',
    transitions: ['wipe', 'cut', 'fade', 'bars'],
    transitionFrames: 8,
    preferred: order(['process', 'flow', 'counter', 'bar-chart', 'progress', 'timeline', 'kinetic-title', 'chat', 'checklist', 'photo-focus']),
    sound: { bpm: 112, root: 55, mode: 'dorian', kit: 'grid', moods: ['tecnologia', 'tech', 'electronica', 'futurista', 'digital'] },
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
    image: { frame: 'bleed', filter: 'saturate(0.82) contrast(1.06) sepia(0.12)' },
    captions: 'lower',
    backdrop: 'film',
    transitions: ['fade', 'cut', 'iris'],
    transitionFrames: 14,
    preferred: order(['photo-focus', 'kinetic-title', 'timeline', 'counter', 'collage', 'progress', 'process', 'checklist']),
    sound: { bpm: 72, root: 50, mode: 'minor', kit: 'ambient', moods: ['calma', 'emotivo', 'cinematic', 'cinematográfico', 'documental'] },
    guide: `Documentary: warm dark canvas, full-bleed photography with a slow Ken Burns, DM Serif Display headlines (emphasis in gold italics), thin hairline rules, a cinematic vignette.
Hierarchy: the photograph is the protagonist; on-screen text is a sober caption-like line (4–8 words), never shouting. Use photo-focus for at least a third of the scenes, with concrete, photographable assetQuery subjects (places, people at work, objects), not abstractions.
Rhythm: unhurried; long fades, slow drift, scenes breathe. Numbers appear as quiet, sourced facts.
Images: natural, slightly warm and desaturated, edge to edge with a dark gradient behind the text.
Transitions: fade is the default; cut for a deliberate change of place or time. No slides, wipes or zooms.`,
    // Negativo: papel cálido claro con tinta oscura; el dorado se oscurece para mantener el contraste
    inverted: { background: '#F2ECE0', surface: '#E8DFCF', ink: '#17130E', muted: '#6B604F', primary: '#8A5A16', accent: '#8A5A16', secondary: '#9A4630', onPrimary: '#F2ECE0' },
  },
};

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
