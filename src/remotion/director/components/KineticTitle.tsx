import React from 'react';
import { useCurrentFrame } from 'remotion';
import { displayType, emphasisStyle, headlineSize, lerp, progress, useAmp, useEnter, useScene } from '../kit';

/**
 * Kinetic typography. Entrada palabra a palabra con el lenguaje de movimiento del estilo:
 * - marker (Explainer): resorte y trazo de acento bajo la expresión destacada
 * - block (Brutalist): palabras que golpean desde una máscara; la destacada se convierte en bloque rojo
 * - glow (Digital): decodificación carácter a carácter con cursor
 * - italic (Documentary): fundido pausado y filete fino al asentarse
 */
export const KineticTitle: React.FC<{ text: string; emphasis: string | null; align?: 'left' | 'center' }> = ({ text, emphasis, align: alignProp }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  // La composición del estilo decide la alineación (centrada en cinético, creador, premium…)
  const align = alignProp ?? layout.align;
  const { u, content } = layout;
  const p = style.palette;
  const mode = style.type.emphasis;
  const words = text.split(/\s+/).filter(Boolean);
  const emph = (emphasis ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  // Mayúsculas y grotesca ocupan más ancho: el titular baja un poco de cuerpo
  const max = (layout.vertical ? 138 : 120) * (style.type.transform === 'uppercase' ? 0.94 : mode === 'italic' ? 1.02 : 1);
  const size = headlineSize(text, u, max, undefined, layout.hs);
  const rise = useAmp(mode === 'italic' ? 26 : 70);
  const stagger = style.motion.staggerFrames;
  const settle = words.length * stagger + 10;
  const underline = progress(frame, settle, settle + (mode === 'block' ? 6 : 14));
  const isEmph = (w: string) => emph.includes(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  // Decodificación: índice del último carácter visible (global, contando espacios) y cursor junto a él
  const totalChars = words.reduce((a, w) => a + w.length + 1, 0) - 1;
  const revealIdx = Math.min(totalChars - 1, Math.floor((frame - DECODE_START) / DECODE_SPEED));
  const decoding = frame - DECODE_START < totalChars * DECODE_SPEED + 4;
  const cursorOn = decoding || Math.floor(frame / 15) % 2 === 0;
  let chars = 0;
  return (
    <div
      style={{
        position: 'absolute',
        left: content.x,
        top: content.y,
        width: content.w,
        height: content.h,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: align === 'center' ? 'center' : 'flex-start',
      }}
    >
      <div style={{ ...displayType(style, size), textAlign: align, maxWidth: content.w }}>
        {words.map((w, i) => {
          const from = chars;
          chars += w.length + 1;
          const hl = isEmph(w);
          if (mode === 'glow') {
            // El cursor va tras el último carácter visible de esta palabra (o al final del titular cuando termina)
            const local = Math.min(w.length - 1, revealIdx - from);
            const here = revealIdx >= from && (revealIdx < from + w.length + 1 || i === words.length - 1);
            return <DecodeWord key={i} text={w} from={from} highlight={hl} cursorAfter={here && cursorOn ? local : -1} />;
          }
          return (
            <Word key={i} delay={i * stagger} rise={rise} highlight={hl} underline={underline} u={u}>
              {w}
            </Word>
          );
        })}
      </div>
      {mode === 'italic' && <div style={{ marginTop: 34 * u, width: 160 * u * underline, height: 2 * u, backgroundColor: p.primary }} />}
    </div>
  );
};

const Word: React.FC<{ delay: number; rise: number; highlight: boolean; underline: number; u: number; children: string }> = ({ delay, rise, highlight, underline, u, children }) => {
  const { style } = useScene();
  const p = style.palette;
  const e = useEnter(delay);
  const mode = style.type.emphasis;
  if (mode === 'block') {
    // Máscara: la palabra sube desde debajo de su línea; la destacada recibe un bloque que barre de izquierda a derecha
    return (
      <span style={{ display: 'inline-block', marginRight: '0.22em', position: 'relative', overflow: 'hidden', verticalAlign: 'top', paddingTop: '0.14em', marginTop: '-0.14em', paddingBottom: '0.04em' }}>
        {highlight && <span style={{ position: 'absolute', left: 0, right: 0, top: '0.16em', bottom: '0.02em', backgroundColor: p.primary, transform: `scaleX(${underline})`, transformOrigin: 'left center' }} />}
        <span style={{ position: 'relative', display: 'inline-block', padding: highlight ? '0 0.06em' : undefined, transform: `translateY(${(1 - e) * 105}%)`, color: highlight && underline > 0.5 ? p.onPrimary : undefined }}>{children}</span>
      </span>
    );
  }
  if (mode === 'outline' || mode === 'swap' || mode === 'underline' || mode === 'highlight') {
    // Énfasis tipográfico del estilo (contorno hueco, cambio de familia, subrayado, marcador): la palabra lo lleva puesto
    return (
      <span style={{ display: 'inline-block', marginRight: '0.24em', opacity: e, transform: `translateY(${lerp(e, rise, 0)}px) scale(${style.motion.kind === 'elastic' ? lerp(e, 0.8, 1) : 1})`, ...(highlight ? emphasisStyle(style, u) : {}) }}>{children}</span>
    );
  }
  if (mode === 'italic') {
    return (
      <span style={{ display: 'inline-block', marginRight: '0.24em', opacity: e, transform: `translateY(${lerp(e, rise, 0)}px)`, ...(highlight ? emphasisStyle(style, u) : {}) }}>{children}</span>
    );
  }
  return (
    <span style={{ display: 'inline-block', marginRight: '0.24em', position: 'relative', overflow: 'visible' }}>
      {highlight && (
        <span
          style={{
            position: 'absolute',
            left: '-0.04em',
            right: '-0.04em',
            bottom: '0.06em',
            height: '0.26em',
            backgroundColor: p.accent,
            transform: `scaleX(${underline})`,
            transformOrigin: 'left center',
            borderRadius: 6 * u,
            zIndex: 0,
          }}
        />
      )}
      <span style={{ position: 'relative', zIndex: 1, display: 'inline-block', opacity: e, transform: `translateY(${lerp(e, rise, 0)}px)`, color: highlight ? p.primary : undefined }}>{children}</span>
    </span>
  );
};

const GLYPHS = '01<>/#_=+*';

/** Palabra que se "decodifica": cada carácter pasa por glifos aleatorios (deterministas) antes de fijarse. */
const DECODE_START = 4;
const DECODE_SPEED = 1.1; // frames por carácter

const DecodeWord: React.FC<{ text: string; from: number; highlight: boolean; cursorAfter: number }> = ({ text, from, highlight, cursorAfter }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  return (
    <span style={{ display: 'inline-block', marginRight: '0.24em', whiteSpace: 'pre', ...(highlight ? emphasisStyle(style, layout.u) : {}) }}>
      {Array.from(text).map((ch, j) => {
        const at = DECODE_START + (from + j) * DECODE_SPEED;
        const settled = frame >= at + 4;
        const visible = frame >= at;
        const g = GLYPHS[(Math.floor(frame / 2) * 7 + (from + j) * 13) % GLYPHS.length]!;
        return (
          // El carácter real reserva su ancho (sin saltos de maquetación); el glifo se superpone hasta fijarse
          <span key={j} style={{ position: 'relative', display: 'inline-block' }}>
            <span style={{ visibility: settled ? 'visible' : 'hidden' }}>{ch}</span>
            {visible && !settled && <span style={{ position: 'absolute', left: 0, top: 0, color: style.palette.primary }}>{g}</span>}
            {j === cursorAfter && <span style={{ position: 'absolute', left: '100%', top: '0.1em', marginLeft: '0.06em', width: '0.42em', height: '0.82em', backgroundColor: style.palette.primary, opacity: 0.9 }} />}
          </span>
        );
      })}
    </span>
  );
};
