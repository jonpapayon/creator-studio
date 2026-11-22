import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { Edl, SubtitleCue, SubtitleStyle } from '../../shared/schemas';
import { SAFE, type Theme } from '../brand/theme';

/**
 * Subtítulos animados — tres variantes:
 *  - editorial (predeterminada): Inter gruesa blanca con contorno suave, palabras clave en dorado,
 *    la palabra activa crece levemente. Máxima legibilidad sobre cualquier fondo.
 *  - boxed: cada línea en una caja negra de marca, texto marfil.
 *  - minimal: revelado palabra a palabra; las palabras clave en DM Serif cursiva.
 * Siempre: máx. 2 líneas, centrados horizontalmente dentro de la zona segura,
 * bajo el rostro y por encima de la zona inferior ocupada por las apps.
 */

function activeCue(cues: SubtitleCue[], t: number): SubtitleCue | null {
  // Búsqueda binaria: los cues están ordenados y no se solapan
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid]!;
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return c;
  }
  return null;
}

const STYLE_SIZE: Record<SubtitleStyle, number> = { editorial: 1, boxed: 0.92, minimal: 0.82 };

export const Subtitles: React.FC<{ edl: Edl; theme: Theme }> = ({ edl, theme }) => {
  const frame = useCurrentFrame();
  const { fps, height, width } = useVideoConfig();
  const t = frame / fps;
  const cue = activeCue(edl.subtitles.cues, t);
  if (!cue) return null;
  const style = edl.subtitles.style;
  const sub = theme.brand.subtitles;
  const size = Math.round(sub.size * STYLE_SIZE[style]);
  const sinceStart = t - cue.start;
  const enter = interpolate(sinceStart, [0, 0.12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  // Durante tarjetas a pantalla completa (fondo marfil) los subtítulos cambian a tinta oscura
  const onPaper = edl.graphics.some((g) => g.placement === 'full' && t >= g.start && t < g.end) ||
    edl.broll.some((b) => b.layout === 'card' && t >= b.start && t < b.end);
  const centerY = edl.subtitles.y * height;
  const maxBottom = height - SAFE.bottom;

  return (
    <div
      style={{
        position: 'absolute',
        left: SAFE.left,
        width: width - SAFE.left - SAFE.right + 40,
        top: Math.min(centerY, maxBottom - size * 2.6) - size * 1.2,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: style === 'boxed' ? 10 : 2,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 14}px)`,
      }}
    >
      {cue.lines.map((line, li) => (
        <div
          key={li}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            columnGap: size * 0.26,
            padding: style === 'boxed' ? `${size * 0.12}px ${size * 0.32}px` : 0,
            background: style === 'boxed' ? 'rgba(23,23,23,0.92)' : 'transparent',
            borderRadius: style === 'boxed' ? size * 0.22 : 0,
          }}
        >
          {line.map((w, wi) => {
            const spoken = t >= w.start;
            const active = t >= w.start && t < w.end + 0.05;
            const pop = active ? interpolate(t - w.start, [0, 0.08, 0.2], [1, 1.07, 1.04], { extrapolateRight: 'clamp' }) : 1;
            let color: string = sub.baseColor;
            let fontFamily = theme.text;
            let fontStyle: React.CSSProperties['fontStyle'] = 'normal';
            let opacity = 1;
            if (style === 'editorial') {
              color = onPaper ? theme.c.black : w.emphasis ? sub.emphasisColor : sub.baseColor;
            } else if (style === 'boxed') {
              color = w.emphasis ? sub.emphasisColor : theme.c.ivory;
            } else {
              opacity = spoken ? 1 : 0.38;
              color = onPaper ? theme.c.black : theme.c.ivory;
              if (w.emphasis) {
                fontFamily = theme.display;
                fontStyle = 'italic';
              }
            }
            const shadow =
              style === 'boxed' || onPaper
                ? 'none'
                : '0 0 2px rgba(0,0,0,0.9), 0 3px 10px rgba(0,0,0,0.55), 0 0 24px rgba(0,0,0,0.25)';
            return (
              <span
                key={wi}
                style={{
                  fontFamily,
                  fontStyle,
                  fontWeight: style === 'minimal' && w.emphasis ? 400 : style === 'minimal' ? 600 : sub.weight,
                  fontSize: style === 'minimal' && w.emphasis ? size * 1.12 : size,
                  lineHeight: 1.18,
                  color,
                  opacity,
                  textShadow: shadow,
                  WebkitTextStroke: style === 'editorial' && !onPaper ? '1.5px rgba(0,0,0,0.35)' : undefined,
                  paintOrder: 'stroke fill',
                  transform: `scale(${style === 'minimal' ? 1 : pop})`,
                  display: 'inline-block',
                  letterSpacing: style === 'minimal' ? 0 : -0.5,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};
