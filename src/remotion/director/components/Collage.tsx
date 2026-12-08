import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene, TimedScene } from '../../../shared/storyboard';
import { displayType, Emphasis, headlineSize, highlightColor, lerp, sceneCues, useEnter, useScene } from '../kit';
import { StyledImage } from '../treatment';

/**
 * Collage editorial: bloques geométricos, la foto de la escena (si hay) recortada en un marco duro,
 * el titular superpuesto y etiquetas pegadas que entran escalonadas.
 * items = etiquetas cortas (0-4) · assetQuery = foto opcional.
 */
export const Collage: React.FC<{ scene: Scene; image: TimedScene['image'] }> = ({ scene, image }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames, baseUrl, index } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const flip = index % 2 === 1;
  const blockA = useEnter(0);
  const blockB = useEnter(4);
  const photoIn = useEnter(6);
  const head = useEnter(10);
  const size = headlineSize(scene.onScreenText, u, vertical ? 112 : 96, 64, layout.hs);
  const photo = { w: content.w * (vertical ? 0.78 : 0.46), h: content.h * (vertical ? 0.5 : 0.8) };
  const photoX = flip ? content.x : content.x + content.w - photo.w;
  const photoY = content.y + (vertical ? 0 : content.h * 0.1);
  const drift = Math.sin(frame / fps / 1.6) * 8 * u;
  const tagSpots = [
    { x: 0.04, y: 0.58, r: -4 },
    { x: 0.5, y: 0.66, r: 3 },
    { x: 0.12, y: 0.8, r: 2 },
    { x: 0.56, y: 0.86, r: -3 },
  ];
  return (
    <>
      <div style={{ position: 'absolute', left: flip ? content.x + content.w * 0.45 : content.x - 40 * u, top: content.y + content.h * 0.12, width: content.w * 0.6 * blockA, height: content.h * 0.36, backgroundColor: p.primary, border: outline ? `${6 * u}px solid ${p.ink}` : 'none', opacity: blockA }} />
      <div style={{ position: 'absolute', left: flip ? content.x - 20 * u : content.x + content.w * 0.62, top: content.y + content.h * 0.55, width: 180 * u, height: 180 * u, borderRadius: '50%', backgroundColor: highlightColor(style), border: outline ? `${6 * u}px solid ${p.ink}` : 'none', transform: `scale(${blockB}) translateY(${drift}px)` }} />
      {Array.from({ length: 7 }, (_, k) => (
        <div key={k} style={{ position: 'absolute', left: (flip ? content.x : content.x + content.w - 150 * u) + k * 22 * u, top: content.y + content.h - 130 * u, width: 8 * u, height: 130 * u * blockB, backgroundColor: p.ink }} />
      ))}
      <div
        style={{
          position: 'absolute',
          left: photoX,
          top: photoY + lerp(photoIn, 50 * u, 0),
          width: photo.w,
          height: photo.h,
          overflow: 'hidden',
          backgroundColor: p.ink,
          border: outline ? `${6 * u}px solid ${p.ink}` : 'none',
          boxShadow: outline ? `${14 * u}px ${14 * u}px 0 ${p.primary}` : '0 20px 50px rgba(0,0,0,0.25)',
          opacity: photoIn,
          transform: `rotate(${flip ? -2 : 2}deg)`,
        }}
      >
        {image ? (
          <StyledImage src={`${baseUrl}${image.file}`} video={image.video} imgStyle={{ transform: `scale(${1.06 + 0.04 * (frame / durationInFrames)})` }} />
        ) : (
          <div style={{ width: '100%', height: '100%', background: `repeating-linear-gradient(${flip ? 45 : -45}deg, ${p.ink} 0 ${18 * u}px, ${p.primary} ${18 * u}px ${36 * u}px)`, opacity: 0.9 }} />
        )}
      </div>
      <div style={{ position: 'absolute', left: content.x, top: content.y + content.h * (vertical ? 0.4 : 0.5), width: content.w * (vertical ? 1 : 0.6), ...displayType(style, size), lineHeight: Math.max(0.98, style.type.lineHeight), opacity: head, transform: `translateY(${lerp(head, 40 * u, 0)}px)` }}>
        <span style={{ backgroundColor: p.background, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone', padding: '0 0.1em' }}>
          <Emphasis text={scene.onScreenText} emphasis={v.emphasis} />
        </span>
      </div>
      {v.items.map((t, i) => {
        const e = useEnter(plan.frames[i]!);
        const s = tagSpots[i % tagSpots.length]!;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: content.x + content.w * s.x,
              top: content.y + content.h * s.y,
              fontFamily: style.fonts.label,
              fontWeight: 700,
              fontSize: 30 * u,
              textTransform: 'uppercase',
              padding: `${10 * u}px ${18 * u}px`,
              backgroundColor: i % 2 ? highlightColor(style) : p.ink,
              color: i % 2 ? p.ink : p.background,
              border: outline ? `${4 * u}px solid ${p.ink}` : 'none',
              transform: `rotate(${s.r}deg) scale(${lerp(e, 1.6, 1)})`,
              opacity: e,
              whiteSpace: 'nowrap',
            }}
          >
            {t}
          </div>
        );
      })}
    </>
  );
};
