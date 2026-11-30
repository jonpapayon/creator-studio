import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { labelType, progress, useAmp, useScene } from '../kit';

/**
 * Fondo vivo de cada escena según el estilo:
 * - shapes: formas geométricas flotantes (Explainer Motion)
 * - grid: rejilla visible, filete grueso e índice gigante perfilado (Editorial Brutalist)
 * - tech: retícula de puntos, línea de barrido y corchetes HUD (Digital Systems)
 * - film: viñeta cinematográfica, luz cálida y filete fino con capítulo (Documentary)
 * La disposición cambia con el índice de escena para que ningún plano se repita.
 */
export const Backdrop: React.FC<{ tone?: 'light' | 'primary' }> = ({ tone = 'light' }) => {
  const { style } = useScene();
  switch (style.backdrop) {
    case 'grid':
      return <GridBackdrop />;
    case 'tech':
      return <TechBackdrop />;
    case 'film':
      return <FilmBackdrop />;
    default:
      return <ShapesBackdrop tone={tone} />;
  }
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const LAYOUTS = [
  [{ kind: 'circle', x: 0.86, y: 0.12, s: 0.42, c: 'primary' }, { kind: 'square', x: 0.06, y: 0.84, s: 0.26, c: 'accent' }],
  [{ kind: 'square', x: 0.9, y: 0.78, s: 0.34, c: 'accent' }, { kind: 'ring', x: 0.1, y: 0.16, s: 0.3, c: 'primary' }],
  [{ kind: 'circle', x: 0.04, y: 0.36, s: 0.3, c: 'secondary' }, { kind: 'ring', x: 0.92, y: 0.9, s: 0.36, c: 'primary' }],
  [{ kind: 'ring', x: 0.84, y: 0.2, s: 0.28, c: 'accent' }, { kind: 'circle', x: 0.16, y: 0.94, s: 0.44, c: 'primary' }],
] as const;

const ShapesBackdrop: React.FC<{ tone: 'light' | 'primary' }> = ({ tone }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const { style, index } = useScene();
  const amp = useAmp(26);
  const p = style.palette;
  const bg = tone === 'primary' ? p.primary : p.background;
  const shapes = LAYOUTS[index % LAYOUTS.length]!;
  const side = Math.min(width, height);
  return (
    <AbsoluteFill style={{ backgroundColor: bg, overflow: 'hidden' }}>
      {shapes.map((sh, i) => {
        const t = frame / fps;
        const dx = Math.sin(t * 0.45 + i * 2.1) * amp;
        const dy = Math.cos(t * 0.38 + i * 1.3) * amp;
        const size = sh.s * side;
        const color = tone === 'primary' ? p.onPrimary : p[sh.c];
        const common: React.CSSProperties = {
          position: 'absolute',
          left: sh.x * width - size / 2,
          top: sh.y * height - size / 2,
          width: size,
          height: size,
          transform: `translate(${dx}px, ${dy}px) rotate(${sh.kind === 'square' ? 12 + t * 4 : 0}deg)`,
          opacity: tone === 'primary' ? 0.1 : 0.14,
        };
        if (sh.kind === 'ring') return <div key={i} style={{ ...common, borderRadius: '50%', border: `${Math.round(size * 0.09)}px solid ${color}` }} />;
        return <div key={i} style={{ ...common, backgroundColor: color, borderRadius: sh.kind === 'circle' ? '50%' : size * 0.16 }} />;
      })}
    </AbsoluteFill>
  );
};

const GridBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const { style, index, total, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const drift = useAmp(14);
  const rule = progress(frame, 0, 8);
  const cols = layout.vertical ? 4 : 6;
  const numSize = (layout.vertical ? 560 : 460) * u;
  // El índice gigante alterna esquina para que cada escena tenga otra composición
  // Siempre en la franja inferior (detrás de los subtítulos, lejos de los titulares), alternando lado
  const numPos: React.CSSProperties = index % 2 === 0 ? { right: -0.06 * numSize, bottom: height * 0.03 } : { left: -0.04 * numSize, bottom: height * 0.02 };
  const ruleY = content.y - 34 * u;
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      {Array.from({ length: cols + 1 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: content.x + (content.w * i) / cols, width: 2 * u, backgroundColor: p.ink, opacity: 0.07 }} />
      ))}
      <div
        style={{
          position: 'absolute',
          ...numPos,
          fontFamily: style.fonts.display,
          fontWeight: 700,
          fontSize: numSize,
          lineHeight: 0.8,
          letterSpacing: -0.06 * numSize,
          color: 'transparent',
          WebkitTextStroke: `${3 * u}px ${p.ink}`,
          opacity: 0.13,
          transform: `translateY(${Math.sin((frame / fps) * 0.4) * drift}px)`,
        }}
      >
        {pad2(index + 1)}
      </div>
      <div style={{ position: 'absolute', left: 0, top: ruleY, width: width * rule, height: 6 * u, backgroundColor: p.ink }} />
      <div style={{ position: 'absolute', left: content.x, top: ruleY - 44 * u, ...labelType(style, 26 * u), color: p.ink, display: 'flex', gap: 24 * u }}>
        <span style={{ backgroundColor: p.primary, color: p.onPrimary, padding: `0 ${8 * u}px` }}>{pad2(index + 1)}</span>
        <span>/ {pad2(total)}</span>
      </div>
    </AbsoluteFill>
  );
};

const Bracket: React.FC<{ x: number; y: number; dx: 1 | -1; dy: 1 | -1; len: number; sw: number; color: string }> = ({ x, y, dx, dy, len, sw, color }) => (
  <div
    style={{
      position: 'absolute',
      left: dx === 1 ? x : x - len,
      top: dy === 1 ? y : y - len,
      width: len,
      height: len,
      borderColor: color,
      borderStyle: 'solid',
      borderWidth: 0,
      [dy === 1 ? 'borderTopWidth' : 'borderBottomWidth']: sw,
      [dx === 1 ? 'borderLeftWidth' : 'borderRightWidth']: sw,
    }}
  />
);

const TechBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const { style, index, total, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const drift = useAmp(20);
  const t = frame / fps;
  const cell = 44 * u;
  const scanY = ((t / 4.5 + index * 0.27) % 1) * height;
  const GLOWS: Array<[number, number]> = [
    [0.82, 0.18],
    [0.18, 0.7],
    [0.75, 0.82],
    [0.25, 0.25],
  ];
  const glow = GLOWS[index % 4]!;
  const br = progress(frame, 2, 14);
  const pad = 30 * u + (1 - br) * 40 * u;
  const len = 46 * u;
  const sw = 2 * u;
  const bc = `${p.primary}99`;
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(circle at ${glow[0] * 100}% ${glow[1] * 100}%, ${p.primary}1C 0%, transparent 45%), radial-gradient(circle at ${(1 - glow[0]) * 100}% ${(1 - glow[1]) * 100}%, ${p.accent}14 0%, transparent 40%)` }} />
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle, ${p.muted}55 ${1.6 * u}px, transparent ${1.9 * u}px)`,
          backgroundSize: `${cell}px ${cell}px`,
          backgroundPosition: `${Math.sin(t * 0.3) * drift}px ${t * 6 * u}px`,
          opacity: 0.5,
        }}
      />
      <div style={{ position: 'absolute', left: 0, width, top: scanY - 120 * u, height: 120 * u, background: `linear-gradient(180deg, transparent, ${p.primary}0A 85%, transparent)` }} />
      <div style={{ position: 'absolute', left: 0, width, top: scanY - 18 * u, height: 2 * u, backgroundColor: p.primary, opacity: 0.12 }} />
      <div style={{ opacity: br }}>
        <Bracket x={content.x - pad} y={content.y - pad} dx={1} dy={1} len={len} sw={sw} color={bc} />
        <Bracket x={content.x + content.w + pad} y={content.y - pad} dx={-1} dy={1} len={len} sw={sw} color={bc} />
        <Bracket x={content.x - pad} y={content.y + content.h + pad} dx={1} dy={-1} len={len} sw={sw} color={bc} />
        <Bracket x={content.x + content.w + pad} y={content.y + content.h + pad} dx={-1} dy={-1} len={len} sw={sw} color={bc} />
      </div>
      <div style={{ position: 'absolute', left: content.x - 30 * u, right: width - content.x - content.w - 30 * u, top: content.y - 30 * u - 56 * u, display: 'flex', justifyContent: 'space-between', ...labelType(style, 24 * u), opacity: br }}>
        <span>
          <span style={{ color: p.primary }}>●</span> SCN_{pad2(index + 1)}/{pad2(total)}
        </span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>T+{t.toFixed(1).padStart(4, '0')}s</span>
      </div>
    </AbsoluteFill>
  );
};

const FilmBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const t = frame / fps;
  const lx = 30 + 40 * ((index * 0.37) % 1) + Math.sin(t * 0.2) * 6;
  const rule = progress(frame, 6, 30);
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${lx}% 20%, ${p.primary}1A 0%, transparent 55%)` }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 45%, transparent 50%, rgba(0,0,0,0.55) 100%)' }} />
      <div style={{ position: 'absolute', left: content.x, top: content.y - 70 * u, display: 'flex', alignItems: 'center', gap: 20 * u, opacity: rule }}>
        <span style={{ fontFamily: style.fonts.display, fontStyle: 'italic', fontSize: 34 * u, color: p.primary }}>{pad2(index + 1)}</span>
        <span style={{ width: 140 * u * rule, height: 2 * u, backgroundColor: p.ink, opacity: 0.35 }} />
      </div>
    </AbsoluteFill>
  );
};
