import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { displayType, emphasisStyle, highlightColor, labelType, lerp, progress, useScene } from '../kit';

/**
 * Cierre editorial: la última frase ocupa la pantalla (palabra a palabra, desde máscara), y abajo el
 * wordmark de la marca (label) con el sitio web (items[0]). Limpio, sin llamada comercial.
 */
export const StatementClose: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const words = scene.onScreenText.split(/\s+/).filter(Boolean);
  const emph = new Set((scene.visual.emphasis ?? '').toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')));
  const longest = Math.max(...words.map((w) => w.length), 1);
  // Una palabra por línea si cabe; el cuerpo lo marca la palabra más larga
  // La anchura real de la fuente del estilo (layout.fw) evita que las tipografías anchas se corten
  const size = Math.min((vertical ? 190 : 160) * u * Math.min(1, layout.fw), (content.w * 0.97) / (longest * (0.66 / layout.fw)));
  const brandAt = Math.round(fps * 1);
  const brand = progress(frame, brandAt, brandAt + 10);
  const rule = progress(frame, 2, 14);
  return (
    <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <div style={{ width: content.w * rule, height: 14 * u, backgroundColor: p.ink }} />
      <div style={{ ...displayType(style, size), lineHeight: 0.9, letterSpacing: -0.05 * size }}>
        {words.map((w, i) => {
          const e = progress(frame, 4 + i * 4, 10 + i * 4, (x) => 1 - Math.pow(1 - x, 3));
          const hl = emph.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
          return (
            <span key={i} style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'top', marginRight: '0.2em', paddingTop: '0.06em', paddingBottom: '0.16em', marginBottom: '-0.16em' }}>
              <span style={{ display: 'inline-block', transform: `translateY(${(1 - e) * 105}%)`, ...(hl ? emphasisStyle(style, u) : {}) }}>{w}</span>
            </span>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', opacity: brand, transform: `translateY(${lerp(brand, 20 * u, 0)}px)` }}>
        <div style={{ fontFamily: style.fonts.display, fontWeight: 700, fontSize: 64 * u, lineHeight: 0.9, letterSpacing: -0.04 * 64 * u, color: p.ink, textTransform: 'uppercase' }}>
          {scene.visual.label}
          <span style={{ display: 'inline-block', width: 22 * u, height: 22 * u, marginLeft: 10 * u, backgroundColor: p.primary }} />
        </div>
        {scene.visual.items[0] && <div style={{ ...labelType(style, 28 * u), textTransform: 'none', color: p.ink, borderBottom: `${4 * u}px solid ${highlightColor(style)}`, paddingBottom: 4 * u }}>{scene.visual.items[0]}</div>}
      </div>
    </div>
  );
};
