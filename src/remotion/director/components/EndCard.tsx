import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { displayType, Emphasis, labelType, lerp, progress, useEnter, useScene } from '../kit';

/**
 * Cierre de marca: nombre de la marca a gran tamaño (label) revelado por bloques, lema (onScreenText)
 * y, opcionalmente, una línea de contacto (items[0]). Limpio, sin exceso de elementos.
 */
export const EndCard: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const brand = (v.label ?? '').trim();
  const brandWords = brand.split(/\s+/).filter(Boolean);
  const longest = Math.max(...brandWords.map((w) => w.length), 1);
  // El nombre ocupa todo el ancho: cuerpo según la palabra más larga (una palabra por línea)
  const brandSize = Math.min((vertical ? 250 : 210) * u, (content.w / (longest * 0.64)) * 1);
  const bar = progress(frame, 2, 12);
  const tag = useEnter(Math.round(fps * 0.7));
  const contact = useEnter(Math.round(fps * 1.2));
  return (
    <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ width: content.w * 0.35 * bar, height: 22 * u, backgroundColor: p.primary, marginBottom: 40 * u, border: outline ? `${5 * u}px solid ${p.ink}` : 'none' }} />
      <div style={{ ...displayType(style, brandSize), lineHeight: 0.88, letterSpacing: -0.05 * brandSize }}>
        {brandWords.map((w, i) => {
          const e = useEnter(4 + i * 5);
          return (
            <div key={i} style={{ overflow: 'hidden', paddingTop: '0.06em' }}>
              <div style={{ transform: `translateY(${(1 - e) * 105}%)`, color: i === brandWords.length - 1 && outline ? p.primary : p.ink }}>{w}</div>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 50 * u, maxWidth: content.w * (vertical ? 0.95 : 0.7), ...displayType(style, (vertical ? 62 : 54) * u), lineHeight: Math.max(1, style.type.lineHeight), opacity: tag, transform: `translateY(${lerp(tag, 30 * u, 0)}px)` }}>
        <Emphasis text={scene.onScreenText} emphasis={v.emphasis} />
      </div>
      {v.items[0] && (
        <div style={{ marginTop: 40 * u, ...labelType(style, 30 * u), color: p.ink, opacity: contact, display: 'flex', alignItems: 'center', gap: 16 * u }}>
          <span style={{ width: 40 * u, height: 4 * u, backgroundColor: p.ink, display: 'inline-block' }} />
          {v.items[0]}
        </div>
      )}
    </div>
  );
};
