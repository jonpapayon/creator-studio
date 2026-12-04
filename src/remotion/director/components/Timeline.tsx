import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { bodyType, Headline, headlineBand, lerp, progress, sceneCues, useEnter, useScene } from '../kit';

/**
 * Línea de tiempo: un eje que se dibuja y momentos que se encienden cuando la voz los nombra.
 * items = «momento|texto» (p. ej. «0 min|Pregunta el precio»). Vertical en 9:16, horizontal en el resto.
 */
export const Timeline: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const n = v.items.length;
  const top = content.y + band.height + 50 * u;
  const bottom = content.y + content.h - 30 * u;
  const axisX = content.x + 40 * u;
  const pos = (i: number) => (vertical ? { x: axisX, y: top + ((bottom - top) * (i + 0.5)) / n } : { x: content.x + (content.w * (i + 0.5)) / n, y: top + (bottom - top) * 0.35 });
  const active = plan.frames.filter((f) => frame >= f).length - 1;
  const lastCue = plan.frames[n - 1] ?? 0;
  const axis = progress(frame, 4, lastCue + 6, (x) => x);
  const sw = (outline ? 6 : style.surface.kind === 'hud' ? 2 : 3) * u;
  const a = pos(0);
  const b = pos(n - 1);
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <svg width={content.x * 2 + content.w} height={content.y + content.h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={p.ink} strokeOpacity={0.15} strokeWidth={sw} strokeDasharray={outline ? undefined : `${8 * u} ${10 * u}`} />
        <line x1={a.x} y1={a.y} x2={lerp(axis, a.x, b.x)} y2={lerp(axis, a.y, b.y)} stroke={outline ? p.ink : p.primary} strokeWidth={sw} />
      </svg>
      {v.items.map((it, i) => {
        const [when, what] = it.split('|').map((x) => x.trim());
        const e = useEnter(plan.frames[i]!);
        const q = pos(i);
        const on = i <= active;
        const node = 44 * u;
        return (
          <React.Fragment key={i}>
            <div
              style={{
                position: 'absolute',
                left: q.x - node / 2,
                top: q.y - node / 2,
                width: node,
                height: node,
                borderRadius: style.radius ? '50%' : 0,
                backgroundColor: on ? p.primary : p.background,
                border: `${(outline ? 6 : 3) * u}px solid ${outline ? p.ink : p.primary}`,
                boxSizing: 'border-box',
                transform: `scale(${lerp(e, 0.3, i === active ? 1.15 : 1)})`,
              }}
            />
            <div
              style={{
                position: 'absolute',
                ...(vertical ? { left: q.x + 60 * u, top: q.y, width: content.x + content.w - q.x - 60 * u, transform: `translateY(-50%) translateX(${lerp(e, 30 * u, 0)}px)` } : { left: q.x - content.w / n / 2 + 10 * u, top: q.y + 50 * u, width: content.w / n - 20 * u, textAlign: 'center', transform: `translateY(${lerp(e, 24 * u, 0)}px)` }),
                opacity: lerp(e, 0, on ? 1 : 0.5),
              }}
            >
              <span style={{ display: 'inline-block', fontFamily: style.fonts.label, fontWeight: 700, fontSize: 28 * u, textTransform: 'uppercase', color: on && outline ? p.onPrimary : p.primary, backgroundColor: on && outline ? p.primary : 'transparent', padding: outline ? `${2 * u}px ${10 * u}px` : 0, marginBottom: 8 * u }}>{when}</span>
              <div style={{ ...bodyType(style, 40 * u), lineHeight: 1.05 }}>{what}</div>
            </div>
          </React.Fragment>
        );
      })}
    </>
  );
};
