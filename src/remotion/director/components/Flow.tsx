import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon, iconFor } from '../icons';
import { bodyType, Headline, headlineBand, highlightColor, lerp, progress, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

/**
 * Flujo de automatización: un núcleo central que se conecta con cada herramienta cuando la voz la nombra;
 * después, los datos circulan por las conexiones. items = nodos (2-4) · label = nombre del núcleo.
 */
export const Flow: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const area = { x: content.x, y: content.y + band.height + 30 * u, w: content.w, h: content.y + content.h - (content.y + band.height + 30 * u) };
  const c = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  const n = v.items.length;
  const nodeW = vertical ? 300 * u : 320 * u;
  const nodeH = 170 * u;
  // Posiciones normalizadas por número de nodos (lectura en Z, nodos hasta el borde del área)
  const SPOTS: Record<number, Array<[number, number]>> = {
    2: [[0, -1], [0, 1]],
    3: [[0, -1], [-0.9, 0.85], [0.9, 0.85]],
    4: [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]],
  };
  const rx = area.w / 2 - nodeW / 2;
  const ry = Math.min(area.h / 2 - nodeH / 2 - 10 * u, vertical ? 380 * u : 300 * u);
  const nodes = (SPOTS[n] ?? SPOTS[4]!).slice(0, n).map(([x, y]) => ({ x: c.x + x * rx, y: c.y + y * ry }));
  const hubIn = useEnter(2);
  const hub = 200 * u;
  const sw = (outline ? 6 : style.surface.kind === 'hud' ? 2 : 4) * u;
  const hubLabel = v.label ?? (lang === 'es' ? 'Sistema' : 'System');
  const allIn = plan.frames[n - 1]! + 10;
  const pulse = Math.max(0, 1 - ((frame - allIn) % 24) / 10);
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <svg width={content.x * 2 + content.w} height={content.y + content.h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {nodes.map((q, i) => {
          const at = plan.frames[i]!;
          const d = progress(frame, at - 8, at + 2);
          const x2 = lerp(d, c.x, q.x);
          const y2 = lerp(d, c.y, q.y);
          const len = Math.hypot(q.x - c.x, q.y - c.y);
          // Paquetes de datos que viajan (ida en los pares, vuelta en los impares)
          const packets = frame > at + 4 ? [0, 0.5].map((off) => (((frame - at) / (fps * 1.1) + off + i * 0.17) % 1)) : [];
          return (
            <g key={i}>
              <line x1={c.x} y1={c.y} x2={x2} y2={y2} stroke={outline ? p.ink : p.primary} strokeOpacity={outline ? 1 : 0.65} strokeWidth={sw} strokeDasharray={style.surface.kind === 'hud' ? `${10 * u} ${8 * u}` : undefined} />
              {packets.map((t, k) => {
                const tt = i % 2 ? 1 - t : t;
                const px = lerp(tt, c.x, q.x);
                const py = lerp(tt, c.y, q.y);
                const s = (outline ? 22 : 16) * u;
                return outline ? (
                  <rect key={k} x={px - s / 2} y={py - s / 2} width={s} height={s} fill={k ? highlightColor(style) : p.primary} stroke={p.ink} strokeWidth={3 * u} />
                ) : (
                  <circle key={k} cx={px} cy={py} r={s / 2} fill={p.primary} opacity={len > 0 ? 1 : 0} />
                );
              })}
            </g>
          );
        })}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: c.x - hub / 2,
          top: c.y - hub / 2,
          width: hub,
          height: hub,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8 * u,
          backgroundColor: p.primary,
          color: p.onPrimary,
          border: outline ? `${6 * u}px solid ${p.ink}` : 'none',
          borderRadius: style.radius ? '50%' : 0,
          boxShadow: outline ? `${10 * u}px ${10 * u}px 0 ${p.ink}` : style.surface.kind === 'hud' ? `0 0 ${50 * u * (0.6 + pulse * 0.4)}px ${p.primary}88` : uiShadow(style, u),
          transform: `scale(${lerp(hubIn, 0.4, 1) * (1 + 0.04 * pulse)})`,
          opacity: hubIn,
          boxSizing: 'border-box',
          zIndex: 2,
        }}
      >
        <Icon name="bolt" size={70 * u} color={p.onPrimary} stroke={2.4} fill={outline ? p.onPrimary : 'none'} />
        <div style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 24 * u, textTransform: 'uppercase', textAlign: 'center', maxWidth: hub - 20 * u, lineHeight: 1 }}>{hubLabel}</div>
      </div>
      {nodes.map((q, i) => {
        const at = plan.frames[i]!;
        const e = useEnter(at);
        const lit = Math.max(0, 1 - (frame - at) / 14);
        const label = v.items[i]!;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: Math.max(content.x, Math.min(content.x + content.w - nodeW, q.x - nodeW / 2)),
              top: q.y - nodeH / 2,
              width: nodeW,
              height: nodeH,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12 * u,
              backgroundColor: lit > 0.3 ? highlightColor(style) : p.surface,
              border: uiBorder(style, u, true),
              borderRadius: uiRadius(style, u),
              boxShadow: uiShadow(style, u, 0.8),
              opacity: e,
              transform: `scale(${lerp(e, 0.6, 1)})`,
              boxSizing: 'border-box',
              zIndex: 2,
            }}
          >
            <Icon name={iconFor(label)} size={56 * u} color={p.ink} stroke={2.2} draw={progress(frame, at, at + 12)} />
            <div style={{ ...bodyType(style, 30 * u), textAlign: 'center', lineHeight: 1, padding: `0 ${10 * u}px` }}>{label}</div>
          </div>
        );
      })}
    </>
  );
};
