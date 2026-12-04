import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon } from '../icons';
import { bodyType, Headline, headlineBand, lerp, progress, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

/**
 * Pantalla dividida «antes / después»: dos columnas que se comparan fila a fila. La izquierda se tacha
 * y se apaga; la derecha se marca con el color principal cuando la voz la nombra.
 * label = «Encabezado A|Encabezado B» · items = «a|b» por fila.
 */
export const SplitScreen: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const [ha, hb] = (v.label ?? 'A|B').split('|').map((x) => x.trim());
  const top = content.y + band.height + 30 * u;
  const gutter = 34 * u;
  const colW = (content.w - gutter) / 2;
  const headH = 92 * u;
  const rowsTop = top + headH + 26 * u;
  const rowH = Math.min(200 * u, (content.y + content.h - rowsTop) / v.items.length);
  const divider = progress(frame, 2, 14);
  const leftIn = useEnter(4);
  const rightIn = useEnter(plan.frames[0]! - 6);
  const col = (i: 0 | 1) => content.x + i * (colW + gutter);
  const heads: Array<[string, boolean, number]> = [
    [ha ?? '', false, leftIn],
    [hb ?? '', true, rightIn],
  ];
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      {heads.map(([h, good, e], i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: col(i as 0 | 1),
            top,
            width: colW,
            height: headH,
            display: 'flex',
            alignItems: 'center',
            padding: `0 ${22 * u}px`,
            boxSizing: 'border-box',
            fontFamily: style.fonts.label,
            fontWeight: 700,
            fontSize: 30 * u,
            textTransform: 'uppercase',
            letterSpacing: 0.02 * 30 * u,
            backgroundColor: good ? p.primary : p.ink,
            color: good ? p.onPrimary : p.background,
            border: outline ? `${5 * u}px solid ${p.ink}` : 'none',
            borderRadius: uiRadius(style, u, 0.5),
            opacity: e,
            transform: `translateY(${lerp(e, -24 * u, 0)}px)`,
          }}
        >
          {h}
        </div>
      ))}
      <div style={{ position: 'absolute', left: content.x + colW + gutter / 2 - 3 * u, top, width: 6 * u, height: (content.y + content.h - top) * divider, backgroundColor: p.ink, opacity: outline ? 1 : 0.2 }} />
      {v.items.map((it, r) => {
        const [a, b] = it.split('|').map((x) => x.trim());
        const at = plan.frames[r]!;
        const eA = useEnter(Math.max(6, at - 10));
        const eB = useEnter(at);
        const strike = progress(frame, at - 2, at + 8);
        const y = rowsTop + r * rowH;
        const cell = (text: string, good: boolean, e: number) => (
          <div
            style={{
              position: 'absolute',
              left: col(good ? 1 : 0),
              top: y,
              width: colW - (outline ? 10 * u : 0),
              height: rowH - 22 * u,
              display: 'flex',
              alignItems: 'center',
              gap: 18 * u,
              padding: `0 ${20 * u}px`,
              boxSizing: 'border-box',
              backgroundColor: good ? p.surface : 'transparent',
              border: good ? uiBorder(style, u) : `${(outline ? 4 : 2) * u}px dashed ${p.ink}55`,
              borderRadius: uiRadius(style, u, 0.6),
              boxShadow: good ? uiShadow(style, u, 0.6) : 'none',
              opacity: good ? e : e * lerp(strike, 1, 0.55),
              transform: `translateX(${lerp(e, (good ? 40 : -40) * u, 0)}px)`,
            }}
          >
            <div style={{ flex: 'none', width: 54 * u, height: 54 * u, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: good ? p.primary : 'transparent', border: good && outline ? `${4 * u}px solid ${p.ink}` : 'none', borderRadius: style.radius ? '50%' : 0 }}>
              <Icon name={good ? 'check' : 'cross'} size={34 * u} color={good ? p.onPrimary : p.muted} stroke={3.2} draw={good ? progress(frame, at, at + 10) : 1} />
            </div>
            <div style={{ position: 'relative', ...bodyType(style, 32 * u), lineHeight: 1.05, color: good ? p.ink : p.muted }}>
              {text}
              {!good && <span style={{ position: 'absolute', left: 0, top: '50%', height: 4 * u, width: `${strike * 100}%`, backgroundColor: p.primary }} />}
            </div>
          </div>
        );
        return (
          <React.Fragment key={r}>
            {cell(a ?? '', false, eA)}
            {cell(b ?? '', true, eB)}
          </React.Fragment>
        );
      })}
    </>
  );
};
