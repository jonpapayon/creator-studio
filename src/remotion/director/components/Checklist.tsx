import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Visual } from '../../../shared/storyboard';
import { bodyType, cueFrames, displayType, Emphasis, lerp, progress, surfaceStyle, useEnter, useScene } from '../kit';

/**
 * Checklist: elementos que entran cuando la voz los menciona, con una marca que se dibuja.
 * Superficie y marca según el estilo (tarjeta + círculo, caja con borde duro, módulo HUD, filete fino).
 */
export const Checklist: React.FC<{ text: string; visual: Visual }> = ({ text, visual }) => {
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content } = layout;
  const head = useEnter(0);
  const cues = cueFrames(visual.items, words, fps, durationInFrames, 10);
  const gap = style.surface.kind === 'outline' ? 40 * u : style.surface.kind === 'rule' ? 10 * u : 34 * u;
  return (
    <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w - (style.surface.kind === 'outline' ? 12 * u : 0), height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap }}>
      <div style={{ ...displayType(style, 80 * u), lineHeight: Math.max(1, style.type.lineHeight), marginBottom: 26 * u, opacity: head, transform: `translateY(${lerp(head, 30 * u, 0)}px)` }}>
        <Emphasis text={text} emphasis={visual.emphasis} />
      </div>
      {visual.items.map((item, i) => (
        <Item key={i} label={item} at={cues[i]!} />
      ))}
    </div>
  );
};

const Item: React.FC<{ label: string; at: number }> = ({ label, at }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  const kind = style.surface.kind;
  const e = useEnter(at);
  const tick = progress(frame, at + 4, at + 14);
  const box = 76 * u;
  const done = tick > 0;
  const check = (color: string, width: number) => <path d="M22 39 L33 50 L55 27" fill="none" stroke={color} strokeWidth={width} strokeLinecap={kind === 'outline' ? 'square' : 'round'} strokeLinejoin={kind === 'outline' ? 'miter' : 'round'} strokeDasharray={50} strokeDashoffset={50 * (1 - tick)} />;
  let marker: React.ReactNode;
  switch (kind) {
    case 'outline':
      marker = (
        <>
          <rect x={4} y={4} width={68} height={68} fill={done ? p.primary : p.surface} stroke={p.ink} strokeWidth={7} />
          {check(p.ink, 9)}
        </>
      );
      break;
    case 'hud':
      marker = (
        <>
          <rect x={6} y={6} width={64} height={64} rx={6} fill={done ? `${p.primary}22` : 'none'} stroke={p.primary} strokeWidth={3} strokeOpacity={done ? 1 : 0.5} />
          {check(p.primary, 6)}
        </>
      );
      break;
    case 'rule':
      marker = (
        <>
          <circle cx={38} cy={38} r={33} fill="none" stroke={p.primary} strokeWidth={2.5} />
          {check(p.primary, 4)}
        </>
      );
      break;
    default:
      marker = (
        <>
          <circle cx={38} cy={38} r={36} fill={p.primary} transform={`scale(${lerp(e, 0.5, 1)})`} style={{ transformOrigin: '38px 38px' }} />
          {check(p.onPrimary, 8)}
        </>
      );
  }
  const enterMove = kind === 'rule' ? `translateY(${lerp(e, 16 * u, 0)}px)` : `translateX(${lerp(e, 60 * u, 0)}px)`;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 32 * u, padding: kind === 'rule' ? `${24 * u}px 0` : `${22 * u}px ${30 * u}px`, ...surfaceStyle(style, u), opacity: e, transform: enterMove }}>
      <svg width={box} height={box} viewBox="0 0 76 76" style={{ flex: 'none', overflow: 'visible' }}>
        {marker}
      </svg>
      <div style={bodyType(style, 52 * u)}>{label}</div>
    </div>
  );
};
