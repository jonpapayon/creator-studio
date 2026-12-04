import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { progress, rand, useAmp, useScene } from '../kit';

/**
 * Fondos de los estilos ampliados. Cada uno es parte del lenguaje (no un papel pintado): la rejilla
 * suiza, el vacío minimalista, la luz premium, el televisor retro, el escenario 3D, el papel del collage,
 * la barra de historias del creador y los campos de color experimentales. Varían con el índice de escena.
 */

/** Swiss: rejilla de 6 columnas, filete fino y un módulo rojo que cambia de posición. */
export const SwissBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const cols = 6;
  const colW = content.w / cols;
  const k = progress(frame, 0, 10);
  const spots = [
    // Arriba a la izquierda: la esquina superior derecha es del motivo persistente
    { x: content.x, y: content.y - 150 * u },
    { x: content.x, y: height - 300 * u },
    { x: content.x + colW * 4, y: height - 300 * u },
  ];
  const spot = spots[index % spots.length]!;
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      {Array.from({ length: cols + 1 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: content.x + colW * i, width: 1.5 * u, backgroundColor: p.ink, opacity: 0.06 }} />
      ))}
      <div style={{ position: 'absolute', left: content.x, top: content.y - 44 * u, width: content.w * k, height: 2 * u, backgroundColor: p.ink }} />
      <div style={{ position: 'absolute', left: spot.x, top: spot.y, width: colW * 0.72 * k, height: colW * 0.72, backgroundColor: p.primary }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width, height: 0 }} />
    </AbsoluteFill>
  );
};

/** Vacío: color liso; en estilos dispersos, un único punto de acento sobre el margen. */
export const VoidBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const sparse = style.layout.density === 'sparse' && style.layout.grid !== 'centered';
  const k = progress(frame, 6, 26);
  return (
    <AbsoluteFill style={{ backgroundColor: p.background }}>
      {sparse && <div style={{ position: 'absolute', left: content.x, top: content.y - 60 * u, width: 16 * u, height: 16 * u, borderRadius: '50%', backgroundColor: p.accent, opacity: k, transform: `scale(${0.4 + 0.6 * k})` }} />}
    </AbsoluteFill>
  );
};

/** Premium: piscinas de luz que barren lentamente, filete dorado y viñeta. */
export const PremiumBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const { style, index, layout } = useScene();
  const p = style.palette;
  const t = frame / fps;
  const x = 30 + 40 * ((index % 3) / 2) + Math.sin(t * 0.25) * 12;
  const y = 28 + Math.cos(t * 0.2 + index) * 8;
  const line = progress(frame, 8, 40);
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 45% at ${x}% ${y}%, ${p.primary}2E 0%, transparent 70%)` }} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 60% 40% at ${100 - x}% ${85 - y / 3}%, ${p.secondary}1F 0%, transparent 70%)` }} />
      <div style={{ position: 'absolute', left: '50%', top: height * 0.86, width: `${40 * line}%`, height: 1.5 * layout.u, transform: 'translateX(-50%)', background: `linear-gradient(90deg, transparent, ${p.primary}AA, transparent)` }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(0,0,0,0.45) 100%)' }} />
    </AbsoluteFill>
  );
};

/** Retro: marco de televisor redondeado y franjas de sol setenteras en una esquina que alterna. */
export const RetroBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u } = layout;
  const p = style.palette;
  const k = progress(frame, 0, 14);
  const colors = [p.primary, p.accent, p.secondary, p.primary];
  const R = Math.min(width, height) * 0.62;
  const right = index % 2 === 0;
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', [right ? 'right' : 'left']: -R * 0.45, bottom: -R * 0.45, width: R, height: R, opacity: 0.9 }}>
        {colors.map((c, i) => {
          const s = R * (1 - i * 0.2) * (0.6 + 0.4 * k);
          return <div key={i} style={{ position: 'absolute', left: (R - s) / 2, top: (R - s) / 2, width: s, height: s, borderRadius: '50%', backgroundColor: i === colors.length - 1 ? p.background : c }} />;
        })}
      </div>
      <div style={{ position: 'absolute', inset: 26 * u, border: `${5 * u}px solid ${p.ink}`, borderRadius: 54 * u, opacity: 0.85 }} />
    </AbsoluteFill>
  );
};

/** Escenario 3D: suelo en perspectiva que avanza, horizonte luminoso y primitivas flotando a distintas profundidades. */
export const StageBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u } = layout;
  const p = style.palette;
  const t = frame / fps;
  const amp = useAmp(18);
  const horizon = height * 0.62;
  const cell = 110 * u;
  const shift = (t * 40 * u) % cell;
  const prims = [
    { x: 0.12, y: 0.22, s: 120, z: 0.6, kind: 'cube', c: p.primary },
    { x: 0.86, y: 0.3, s: 90, z: 0.4, kind: 'ring', c: p.accent },
    { x: 0.78, y: 0.12, s: 60, z: 0.8, kind: 'cube', c: p.secondary },
  ];
  return (
    <AbsoluteFill style={{ background: `linear-gradient(180deg, ${p.background} 0%, ${p.surface} ${(horizon / height) * 100}%, ${p.background} 100%)`, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: horizon - 60 * u, width, height: 120 * u, background: `radial-gradient(ellipse 60% 50% at 50% 50%, ${p.primary}55, transparent 70%)` }} />
      <div style={{ position: 'absolute', left: -width, top: horizon, width: width * 3, height: height, perspective: 600 * u, perspectiveOrigin: '50% 0%' }}>
        <div
          style={{
            width: '100%',
            height: '100%',
            transform: 'rotateX(72deg)',
            transformOrigin: '50% 0%',
            backgroundImage: `linear-gradient(${p.ink}22 ${2 * u}px, transparent ${2 * u}px), linear-gradient(90deg, ${p.ink}22 ${2 * u}px, transparent ${2 * u}px)`,
            backgroundSize: `${cell}px ${cell}px`,
            backgroundPosition: `0 ${shift}px`,
            maskImage: 'linear-gradient(180deg, #000 0%, transparent 70%)',
            WebkitMaskImage: 'linear-gradient(180deg, #000 0%, transparent 70%)',
          }}
        />
      </div>
      {prims.map((pr, i) => {
        if ((index + i) % 3 === 2) return null;
        const s = pr.s * u;
        const dx = Math.sin(t * 0.6 + i * 2) * amp * pr.z;
        const dy = Math.cos(t * 0.5 + i) * amp * pr.z;
        const rot = t * 25 * (i % 2 ? -1 : 1);
        const common: React.CSSProperties = { position: 'absolute', left: pr.x * width - s / 2 + dx, top: pr.y * height - s / 2 + dy, width: s, height: s, opacity: 0.85 };
        if (pr.kind === 'ring') return <div key={i} style={{ ...common, borderRadius: '50%', border: `${10 * u}px solid ${pr.c}`, transform: `rotateX(60deg) rotateZ(${rot}deg)` }} />;
        return (
          <div key={i} style={{ ...common, transform: `rotate(${rot}deg)`, background: `linear-gradient(135deg, ${pr.c}, ${pr.c}88)`, borderRadius: 12 * u, boxShadow: `${14 * u}px ${18 * u}px 0 rgba(0,0,0,0.35), inset ${-8 * u}px ${-8 * u}px 0 rgba(0,0,0,0.18)` }} />
        );
      })}
    </AbsoluteFill>
  );
};

/** Papel de collage: recortes, una tira de papel rasgado y cinta adhesiva en los márgenes. */
export const PaperBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u } = layout;
  const p = style.palette;
  const k = Math.floor(progress(frame, 0, 10) * 4) / 4;
  const torn = Array.from({ length: 24 }, (_, i) => `${(i / 23) * 100}% ${rand(i + index * 13) * 22}%`).join(', ');
  const scraps = [
    { x: -0.06, y: 0.07, w: 0.34, h: 0.1, r: -6, c: p.surface },
    { x: 0.74, y: 0.83, w: 0.36, h: 0.12, r: 5, c: p.secondary },
    { x: 0.8, y: 0.05, w: 0.26, h: 0.08, r: 8, c: p.accent },
  ];
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      {scraps.map((s, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: (s.x + (index % 2) * 0.02) * width,
            top: s.y * height,
            width: s.w * width,
            height: s.h * height,
            backgroundColor: s.c,
            opacity: 0.85 * k,
            transform: `rotate(${s.r * (index % 2 ? -1 : 1)}deg)`,
            boxShadow: `${4 * u}px ${6 * u}px 0 rgba(0,0,0,0.12)`,
            backgroundImage: i === 1 ? `radial-gradient(${p.ink}33 22%, transparent 24%)` : undefined,
            backgroundSize: `${10 * u}px ${10 * u}px`,
          }}
        />
      ))}
      <div style={{ position: 'absolute', left: 0, bottom: 0, width, height: height * 0.07, backgroundColor: p.surface, clipPath: `polygon(${torn}, 100% 100%, 0% 100%)`, opacity: 0.9 }} />
    </AbsoluteFill>
  );
};

/** Creador: barra segmentada de historias (avance del video por escenas) y una mancha de color viva. */
export const CreatorBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, fps } = useVideoConfig();
  const { style, index, total, layout, durationInFrames } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const t = frame / fps;
  const seg = (content.w - (total - 1) * 8 * u) / Math.max(1, total);
  const fill = Math.min(1, frame / Math.max(1, durationInFrames));
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: (index % 2 ? 0.55 : -0.25) * width, top: (0.15 + (index % 3) * 0.2) * width, width: width * 0.7, height: width * 0.7, borderRadius: '50%', backgroundColor: p.primary, opacity: 0.1, transform: `scale(${1 + Math.sin(t) * 0.04})` }} />
      {Array.from({ length: total }, (_, i) => (
        <div key={i} style={{ position: 'absolute', left: content.x + i * (seg + 8 * u), top: 190 * u, width: seg, height: 8 * u, borderRadius: 4 * u, backgroundColor: `${p.ink}22`, overflow: 'hidden' }}>
          <div style={{ width: `${(i < index ? 1 : i === index ? fill : 0) * 100}%`, height: '100%', backgroundColor: p.ink }} />
        </div>
      ))}
    </AbsoluteFill>
  );
};

/** Experimental: círculo gigante recortado, campo de color girado y líneas en tensión; cambia por escena. */
export const ExperimentalBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const { style, index, layout } = useScene();
  const { u } = layout;
  const p = style.palette;
  const t = frame / fps;
  const k = progress(frame, 0, 8);
  const jit = (s: number) => (rand(Math.floor(frame / 3) + s) - 0.5) * 4 * u;
  const variant = index % 3;
  const circle = [
    { x: 0.78, y: 0.18, s: 0.9 },
    { x: 0.1, y: 0.82, s: 1.1 },
    { x: 0.95, y: 0.7, s: 0.8 },
  ][variant]!;
  return (
    <AbsoluteFill style={{ backgroundColor: p.background, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: circle.x * width - (circle.s * width) / 2 + jit(1), top: circle.y * height - (circle.s * width) / 2, width: circle.s * width * k, height: circle.s * width * k, borderRadius: '50%', backgroundColor: p.primary, opacity: 0.9 }} />
      <div style={{ position: 'absolute', left: (variant === 1 ? 0.55 : -0.1) * width, top: (0.58 - variant * 0.12) * height, width: width * 0.6, height: 90 * u, backgroundColor: p.secondary, transform: `rotate(${-8 + variant * 9}deg) translateX(${jit(2)}px)`, mixBlendMode: 'multiply' }} />
      {[0, 1].map((i) => (
        <div key={i} style={{ position: 'absolute', left: -width * 0.2, top: (0.3 + i * 0.37 + variant * 0.05) * height, width: width * 1.4 * k, height: 3 * u, backgroundColor: p.ink, transform: `rotate(${(i ? 11 : -6) + Math.sin(t * 0.3) * 1.5}deg)` }} />
      ))}
    </AbsoluteFill>
  );
};
