import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon } from '../icons';
import { displayType, easeInOut, Emphasis, headlineSize, highlightColor, labelType, lerp, progress, sceneCues, useScene } from '../kit';
import { InfoCard, scatterSpots } from './InfoCards';

/**
 * Datos que se conectan: las tarjetas parten de la misma disposición caótica que data-scatter, viajan hasta
 * ordenarse alrededor de un núcleo (label = nombre, p. ej. «Memoria operativa») y se enlazan con él una a una;
 * después los datos circulan por las conexiones. La transformación caos → sistema es el clímax visual.
 */
export const DataConverge: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const { style, layout, words, durationInFrames, index } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const move = plan.extra.find((x) => x.key === 'move')!.frame;
  const lock = plan.extra.find((x) => x.key === 'lock')!.frame;
  const items = scene.visual.items;
  const n = items.length;
  const headSize = headlineSize(scene.onScreenText, u, vertical ? 84 : 72, 56, layout.hs);
  const area = { x: content.x, y: content.y + 40 * u, w: content.w, h: content.h - 330 * u };
  const c = { x: area.x + area.w / 2, y: area.y + area.h * 0.5 - 10 * u };
  const spots = scatterSpots(n, index); // misma semilla que la escena dispersa anterior (índice − 1 + 1)
  const cardW = (vertical ? 0.4 : 0.26) * area.w;
  const cardH = 190 * u;
  // Destino: rejilla ordenada en dos columnas a los lados del núcleo
  const target = items.map((_, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const rows = Math.ceil(n / 2);
    return { x: col === 0 ? area.x : area.x + area.w - cardW, y: area.y + (row * (area.h - cardH)) / Math.max(1, rows - 1) };
  });
  const travel = progress(frame, move, lock, easeInOut);
  const core = progress(frame, lock - 6, lock + 4);
  const hub = 220 * u;
  const pulse = frame > lock ? Math.max(0, 1 - ((frame - lock) % 20) / 10) : 0;
  const sw = (outline ? 6 : 3) * u;
  return (
    <>
      <svg width={width} height={content.y + content.h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {target.map((tg, i) => {
          const at = plan.frames[i]!;
          const d = progress(frame, at - 3, at + 7);
          if (d <= 0) return null;
          const ax = tg.x + (tg.x < c.x ? cardW : 0);
          const ay = tg.y + cardH / 2;
          const x2 = lerp(d, c.x, ax);
          const y2 = lerp(d, c.y, ay);
          const k = ((frame - at) / (fps * 0.8) + i * 0.2) % 1;
          return (
            <g key={i}>
              <line x1={c.x} y1={c.y} x2={x2} y2={y2} stroke={outline ? p.ink : p.primary} strokeWidth={sw} />
              {frame > at + 6 && <rect x={lerp(k, ax, c.x) - 9 * u} y={lerp(k, ay, c.y) - 9 * u} width={18 * u} height={18 * u} fill={i % 2 ? highlightColor(style) : p.primary} stroke={p.ink} strokeWidth={2 * u} />}
            </g>
          );
        })}
      </svg>
      {items.map((label, i) => {
        const s = spots[i]!;
        const fromX = area.x + s.x * area.w;
        const fromY = area.y + s.y * area.h;
        const tg = target[i]!;
        const jitter = (1 - travel) * Math.sin(frame * 0.3 + i) * 6 * u;
        return (
          <div key={i} style={{ position: 'absolute', left: lerp(travel, fromX, tg.x) + jitter, top: lerp(travel, fromY, tg.y), transform: `rotate(${lerp(travel, s.r, 0)}deg) scale(${lerp(travel, 1, 0.92)})`, zIndex: 2 }}>
            <InfoCard label={label} style={style} u={u} w={cardW} seed={i + 1} />
          </div>
        );
      })}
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
          gap: 10 * u,
          backgroundColor: p.primary,
          color: p.onPrimary,
          border: outline ? `${6 * u}px solid ${p.ink}` : 'none',
          boxShadow: outline ? `${12 * u}px ${12 * u}px 0 ${highlightColor(style)}` : 'none',
          transform: `scale(${core * (1 + 0.05 * pulse)}) rotate(${lerp(core, -20, 0)}deg)`,
          zIndex: 3,
          boxSizing: 'border-box',
        }}
      >
        <Icon name="database" size={70 * u} color={p.onPrimary} stroke={2.4} />
        <div style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 24 * u, textTransform: 'uppercase', textAlign: 'center', lineHeight: 1.05, padding: `0 ${10 * u}px` }}>{scene.visual.label ?? 'Memoria'}</div>
      </div>
      <div style={{ position: 'absolute', left: content.x, top: content.y + content.h - 200 * u, width: content.w, ...displayType(style, headSize), lineHeight: Math.max(1, style.type.lineHeight), opacity: progress(frame, lock, lock + 8), transform: `translateY(${lerp(progress(frame, lock, lock + 8), 30 * u, 0)}px)` }}>
        <Emphasis text={scene.onScreenText} emphasis={scene.visual.emphasis} />
      </div>
      <div style={{ position: 'absolute', left: content.x, top: content.y + content.h - 262 * u, ...labelType(style, 24 * u), color: p.ink, display: 'flex', gap: 10 * u }}>
        {/* Progreso sin palabras: un punto por elemento que se enciende al conectarse (sin rótulos inventados) */}
        {Array.from({ length: n }, (_, k) => (
          <span key={k} style={{ width: 16 * u, height: 16 * u, borderRadius: style.radius ? '50%' : 0, border: `${2 * u}px solid ${p.ink}`, backgroundColor: frame >= plan.frames[k]! ? p.primary : 'transparent' }} />
        ))}
      </div>
    </>
  );
};
