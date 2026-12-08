import React, { createContext, useContext } from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { fontFit, INTENSITY_SCALE, type StyleSystem } from '../../shared/director-styles';
export { fontFit };
import type { Intensity, TimedWord, VideoFormat } from '../../shared/storyboard';

/**
 * Kit común de la biblioteca de motion graphics: layout por formato, contexto de escena,
 * resortes según estilo/intensidad y sincronización con la narración.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  /** Unidad: 1 px a 1080 de lado menor. */
  u: number;
  /** Área de contenido (fuera de zonas de interfaz de las apps y de la banda de subtítulos). */
  content: Box;
  /** Banda reservada a los subtítulos: ningún componente dibuja aquí. */
  captions: Box;
  vertical: boolean;
  /** Escala del titular según la composición del estilo. */
  hs: number;
  /** Alineación por defecto del titular. */
  align: 'left' | 'center';
  /** Corrección por anchura de la tipografía (≈1 para una grotesca; <1 en fuentes anchas, >1 en condensadas). */
  fw: number;
}


/**
 * Áreas del cuadro. Sin estilo: la retícula común. Con estilo, su composición desplaza y estrecha el área de
 * contenido (márgenes amplios del minimalismo, contenido bajo del documental, sangrado del cinético…)
 * sin invadir nunca la banda de subtítulos ni las zonas de interfaz de las apps.
 */
export function makeLayout(format: VideoFormat, width: number, height: number, comp?: StyleSystem['layout'], fw = 1): Layout {
  const u = Math.min(width, height) / 1080;
  const base: Omit<Layout, 'hs' | 'align' | 'fw'> =
    format === '9:16'
      ? { u, vertical: true, content: { x: 90 * u, y: 250 * u, w: width - 240 * u, h: 1060 * u }, captions: { x: 90 * u, y: 1350 * u, w: width - 240 * u, h: 170 * u } }
      : format === '1:1'
        ? { u, vertical: false, content: { x: 80 * u, y: 80 * u, w: width - 160 * u, h: 700 * u }, captions: { x: 80 * u, y: 820 * u, w: width - 160 * u, h: 180 * u } }
        : { u, vertical: false, content: { x: 140 * u, y: 90 * u, w: width - 280 * u, h: 690 * u }, captions: { x: 240 * u, y: 830 * u, w: width - 480 * u, h: 170 * u } };
  if (!comp) return { ...base, hs: 1, align: 'left', fw: 1 };
  const c = base.content;
  // Margen horizontal: la diferencia se reparte respetando un mínimo de 48 px a cada lado
  const extra = (c.x * (comp.margin - 1));
  const x = Math.max(48 * u, c.x + extra);
  const w = Math.max(c.w * 0.6, c.w - 2 * (x - c.x));
  const dy = Math.max(0, Math.min(0.25, comp.offsetY)) * c.h;
  return { ...base, content: { x, y: c.y + dy, w, h: c.h - dy }, hs: comp.headlineScale * fw, align: comp.align, fw };
}

export interface SceneEnv {
  style: StyleSystem;
  intensity: Intensity;
  layout: Layout;
  /** Índice de la escena (para variar la composición del fondo). */
  index: number;
  /** Palabras de la narración de esta escena, en segundos relativos al inicio de la escena. */
  words: TimedWord[];
  durationInFrames: number;
  baseUrl: string;
  /** Número total de escenas (para índices "03 / 06"). */
  total: number;
}

export const SceneContext = createContext<SceneEnv | null>(null);
export function useScene(): SceneEnv {
  const v = useContext(SceneContext);
  if (!v) throw new Error('useScene fuera de una escena');
  return v;
}

export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/**
 * Entrada 0→1 según el movimiento del estilo, escalada por intensidad:
 * resorte (explainer), golpe seco (brutalist), pasos cuantizados (digital) o fundido largo (documentary).
 */
export function useEnter(delayFrames = 0): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, intensity } = useScene();
  const k = INTENSITY_SCALE[intensity];
  const dur = Math.max(4, Math.round(style.motion.enterSec * fps * (k > 1 ? 0.85 : k < 1 ? 1.2 : 1)));
  const f = frame - delayFrames;
  switch (style.motion.kind) {
    case 'elastic':
      // Rebote marcado (tipografía cinética, creador)
      return spring({ frame: f, fps, config: { damping: style.motion.damping / Math.max(0.7, k * 0.9), mass: 0.6, stiffness: 190 }, durationInFrames: Math.round(dur * 1.5) });
    case 'glide':
      // Deslizamiento largo y caro, sin rebote (premium, suizo)
      return progress(f, 0, dur, Easing.bezier(0.22, 1, 0.36, 1));
    case 'stop': {
      // Animación a dos fotogramas (stop motion de recortes y retro)
      const f2 = Math.floor(f / 2) * 2;
      return progress(f2, 0, dur, Easing.bezier(0.3, 0.8, 0.3, 1));
    }
    case 'glitch': {
      // Golpe seco con parpadeos deterministas durante la entrada
      const p = progress(f, 0, dur, Easing.bezier(0.05, 0.9, 0.1, 1));
      if (p > 0 && p < 1 && rand(f * 7.3 + delayFrames) > 0.72) return rand(f * 3.1) > 0.5 ? 1 : 0.15;
      return p;
    }
    case 'snap':
      return progress(f, 0, dur, Easing.bezier(0.05, 0.9, 0.1, 1));
    case 'steps': {
      const steps = 5;
      return Math.floor(progress(f, 0, dur, (x) => x) * steps) / steps;
    }
    case 'smooth':
      return progress(f, 0, dur, Easing.bezier(0.33, 0, 0.2, 1));
    default:
      return spring({
        frame: f,
        fps,
        config: { damping: style.motion.damping / Math.max(0.6, k * 0.9), mass: 0.7, stiffness: 120 },
        durationInFrames: Math.round(style.motion.enterSec * fps * (k > 1 ? 0.85 : 1.1)),
      });
  }
}

/** Estilo tipográfico del titular según el estilo (familia, peso, caja, interletrado). */
export function displayType(style: StyleSystem, size: number): React.CSSProperties {
  return {
    ...(style.depth === '3d' ? { textShadow: extrude(size) } : {}),
    fontFamily: style.fonts.display,
    fontWeight: style.fonts.displayWeight,
    fontSize: size,
    lineHeight: style.type.lineHeight,
    letterSpacing: style.type.tracking * size,
    textTransform: style.type.transform,
    color: style.palette.ink,
  };
}

/**
 * Anchura real de un texto con la tipografía de titular del estilo (canvas 2D measureText, el mismo método que
 * fitText de @remotion/layout-utils, sin dependencia). Requiere las fuentes cargadas: DirectorMain no dibuja
 * escenas hasta entonces. Fuera del navegador devuelve una estimación por carácter.
 */
export function measureDisplay(style: StyleSystem, text: string, size: number): number {
  const shown = style.type.transform === 'uppercase' ? text.toUpperCase() : text;
  const tracking = style.type.tracking * size * Math.max(0, shown.length - 1);
  if (typeof document === 'undefined') return shown.length * size * 0.62 + tracking;
  const ctx = (measureDisplay as unknown as { ctx?: CanvasRenderingContext2D }).ctx ?? ((measureDisplay as unknown as { ctx?: CanvasRenderingContext2D }).ctx = document.createElement('canvas').getContext('2d')!);
  ctx.font = `${style.fonts.displayWeight} ${size}px ${style.fonts.display}`;
  return ctx.measureText(shown).width + tracking;
}

/** Cuerpo de titular que hace caber el texto en una línea de `width` px (entre min y max). */
export function fitDisplay(style: StyleSystem, text: string, width: number, min: number, max: number): number {
  const ref = 100;
  const w = measureDisplay(style, text, ref);
  return Math.max(min, Math.min(max, w > 0 ? (ref * width) / w : max));
}

/** Volumen tipográfico (3D): capas desplazadas que simulan una extrusión, más una sombra suave de contacto. */
function extrude(size: number): string {
  const d = Math.max(1, size / 60);
  return [1, 2, 3, 4, 5, 6].map((i) => `${i * d * 0.7}px ${i * d}px 0 rgba(0,0,0,${0.5 - i * 0.05})`).join(', ') + `, 0 ${size * 0.18}px ${size * 0.3}px rgba(0,0,0,0.45)`;
}

const LEGACY_IDS = new Set(['explainer-motion', 'editorial-brutalist', 'brutalist-signal', 'digital-systems', 'documentary']);

/** Texto secundario (etiquetas de pasos, elementos de lista). */
export function bodyType(style: StyleSystem, size: number): React.CSSProperties {
  return {
    fontFamily: style.fonts.text,
    fontWeight: style.id === 'documentary' ? 500 : LEGACY_IDS.has(style.id) ? 700 : style.fonts.textWeight,
    fontSize: size,
    lineHeight: 1.1,
    color: style.palette.ink,
    textTransform: style.type.transform,
    letterSpacing: style.type.transform === 'uppercase' ? -0.01 * size : undefined,
  };
}

/** Línea de metadatos (fuente del dato, etiqueta de sistema). */
export function labelType(style: StyleSystem, size: number): React.CSSProperties {
  const mono = style.fonts.label.includes('Mono');
  return {
    fontFamily: style.fonts.label,
    fontWeight: mono ? 400 : 500,
    fontSize: mono ? size * 0.92 : size,
    letterSpacing: mono ? 0.02 * size : undefined,
    textTransform: mono ? 'uppercase' : undefined,
    color: style.palette.muted,
  };
}

/** Superficie de tarjeta/elemento según el estilo. `active` resalta (paso actual, elemento marcado). */
export function surfaceStyle(style: StyleSystem, u: number, active = false): React.CSSProperties {
  const p = style.palette;
  const sw = style.surface.stroke * u;
  switch (style.surface.kind) {
    case 'outline':
      return { backgroundColor: active ? p.primary : p.surface, border: `${sw}px solid ${p.ink}`, borderRadius: 0, boxShadow: `${10 * u}px ${10 * u}px 0 ${p.ink}` };
    case 'hud':
      return { backgroundColor: active ? `${p.primary}1F` : `${p.surface}CC`, border: `${sw}px solid ${active ? p.primary : `${p.primary}55`}`, borderRadius: style.radius * u, boxShadow: active ? `0 0 ${28 * u}px ${p.primary}44` : 'none' };
    case 'rule':
      return { backgroundColor: 'transparent', borderTop: `${sw}px solid ${active ? p.primary : `${p.ink}40`}`, borderRadius: 0 };
    case 'glass':
      return { backgroundColor: active ? `${p.primary}26` : `${p.surface}B8`, border: `${Math.max(1, sw)}px solid ${active ? p.primary : `${p.ink}22`}`, borderRadius: style.radius * u, boxShadow: `0 ${24 * u}px ${60 * u}px rgba(0,0,0,0.35), inset 0 ${1.5 * u}px 0 ${p.ink}14` };
    case 'paper':
      return { backgroundColor: active ? p.accent : p.surface, borderRadius: 2 * u, boxShadow: `${5 * u}px ${7 * u}px 0 rgba(0,0,0,0.16)`, borderBottom: `${sw}px solid ${p.ink}22` };
    case 'flat':
      return { backgroundColor: active ? p.primary : p.surface, borderRadius: style.radius * u };
    default:
      return { backgroundColor: p.surface, borderRadius: style.radius * 0.6 * u, boxShadow: style.depth === '3d' ? `0 ${26 * u}px ${50 * u}px rgba(0,0,0,0.45), inset 0 ${2 * u}px 0 rgba(255,255,255,0.12)` : `0 ${10 * u}px ${30 * u}px rgba(20,22,28,0.08)` };
  }
}

/** Amplitud de movimiento en px según intensidad. */
export function useAmp(px: number): number {
  const { intensity, layout } = useScene();
  return px * INTENSITY_SCALE[intensity] * layout.u;
}

export function lerp(p: number, a: number, b: number): number {
  return a + (b - a) * p;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function progress(frame: number, from: number, to: number, ease = easeOut): number {
  return interpolate(frame, [from, to], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
}

export { cueFrames, sceneCues } from '../../shared/cues';

/** Estilo de la expresión destacada según el estilo visual. */
export function emphasisStyle(style: StyleSystem, u: number): React.CSSProperties {
  const p = style.palette;
  switch (style.type.emphasis) {
    case 'block':
      return { backgroundColor: p.primary, color: p.onPrimary, padding: '0 0.08em', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' };
    case 'glow':
      return { color: p.primary, textShadow: `0 0 ${18 * u}px ${p.primary}88` };
    case 'italic':
      return { color: p.primary, fontStyle: 'italic' };
    case 'underline':
      return { textDecorationLine: 'underline', textDecorationColor: p.accent, textDecorationThickness: '0.07em', textUnderlineOffset: '0.14em' };
    case 'outline':
      return { color: 'transparent', WebkitTextStroke: `${Math.max(2, 3 * u)}px ${p.primary}` };
    case 'swap':
      // Cambio de familia: serif cursiva dentro de un titular sans (o viceversa)
      return { fontFamily: style.fonts.swap ?? "'Fraunces', Georgia, serif", fontStyle: 'italic', fontWeight: 400, textTransform: 'none', letterSpacing: '-0.01em', color: p.primary };
    case 'highlight':
      return { backgroundImage: `linear-gradient(transparent 52%, ${p.accent} 52%, ${p.accent} 94%, transparent 94%)`, padding: '0 0.06em', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' };
    default:
      return { color: p.primary };
  }
}

/** Texto con una palabra/expresión destacada (tratamiento según el estilo de la escena). */
export const Emphasis: React.FC<{ text: string; emphasis: string | null; children?: never }> = ({ text, emphasis }) => {
  const { style, layout } = useScene();
  if (!emphasis) return <>{text}</>;
  const i = text.toLowerCase().indexOf(emphasis.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span style={emphasisStyle(style, layout.u)}>{text.slice(i, i + emphasis.length)}</span>
      {text.slice(i + emphasis.length)}
    </>
  );
};

/** Tamaño de titular que encaja según la longitud del texto. */
export function headlineSize(text: string, u: number, max = 132, min = 70, scale = 1): number {
  const chars = text.length;
  return Math.round(Math.max(min, Math.min(max, max - (chars - 14) * 1.9)) * u * scale);
}

/**
 * Titular de los componentes con interfaz o diagrama debajo: ocupa una franja superior del área
 * de contenido y entra con el movimiento del estilo. Devuelve la altura usada para maquetar el resto.
 */
export function headlineBand(text: string, u: number, vertical: boolean, scale = 1): { size: number; height: number } {
  const size = headlineSize(text, u, vertical ? 84 : 72, vertical ? 56 : 50, scale);
  const perLine = Math.max(8, Math.floor((vertical ? 840 : 1300) / (size / u) / 0.6));
  const lines = Math.min(3, Math.ceil(text.length / perLine));
  return { size, height: Math.round(lines * size * 1.02 + 40 * u) };
}

export const Headline: React.FC<{ text: string; emphasis: string | null; top: number; left: number; width: number; size: number; align?: 'left' | 'center'; delay?: number }> = ({ text, emphasis, top, left, width, size, align: alignProp, delay = 0 }) => {
  const { style, layout } = useScene();
  const align = alignProp ?? layout.align;
  const e = useEnter(delay);
  return (
    <div style={{ position: 'absolute', left, top, width, ...displayType(style, size), lineHeight: Math.max(1, style.type.lineHeight), textAlign: align, opacity: e, transform: `translateY(${lerp(e, 34 * layout.u, 0)}px)` }}>
      <Emphasis text={text} emphasis={emphasis} />
    </div>
  );
};

/** Sombra dura / suave / brillo de un elemento de interfaz según el estilo. */
export function uiShadow(style: StyleSystem, u: number, k = 1): string {
  switch (style.surface.kind) {
    case 'outline':
      return `${10 * u * k}px ${10 * u * k}px 0 ${style.palette.ink}`;
    case 'hud':
      return `0 0 ${24 * u * k}px ${style.palette.primary}33`;
    case 'rule':
      return `0 ${20 * u}px ${50 * u}px rgba(0,0,0,0.35)`;
    case 'glass':
      return `0 ${24 * u * k}px ${60 * u * k}px rgba(0,0,0,0.38)`;
    case 'paper':
      return `${5 * u * k}px ${7 * u * k}px 0 rgba(0,0,0,0.18)`;
    case 'flat':
      return 'none';
    default:
      return style.depth === '3d' ? `0 ${26 * u * k}px ${50 * u * k}px rgba(0,0,0,0.45)` : `0 ${14 * u * k}px ${40 * u * k}px rgba(20,22,28,0.12)`;
  }
}

/** Borde de un elemento de interfaz según el estilo. */
export function uiBorder(style: StyleSystem, u: number, strong = false): string {
  const p = style.palette;
  switch (style.surface.kind) {
    case 'outline':
      return `${(strong ? 6 : 5) * u}px solid ${p.ink}`;
    case 'hud':
      return `${2 * u}px solid ${strong ? p.primary : `${p.primary}66`}`;
    case 'rule':
      return `${1.5 * u}px solid ${p.ink}40`;
    case 'glass':
      return `${1.5 * u}px solid ${strong ? p.primary : `${p.ink}22`}`;
    case 'paper':
      return strong ? `${3 * u}px solid ${p.ink}` : 'none';
    default:
      return 'none';
  }
}

/** Radio de esquinas de interfaz (0 en estilos de bordes duros). */
export function uiRadius(style: StyleSystem, u: number, k = 1): number {
  return style.radius * 0.6 * u * k;
}

/** Pseudoaleatorio determinista en [0, 1). */
export function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Color de resalte para pegatinas, insignias e iconos: el acento, salvo que coincida con la tinta. */
export function highlightColor(style: StyleSystem): string {
  const p = style.palette;
  return p.accent.toLowerCase() === p.ink.toLowerCase() ? p.surface : p.accent;
}
