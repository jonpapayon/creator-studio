import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { Theme } from '../brand/theme';

export const easeOut = Easing.bezier(0.2, 0.8, 0.2, 1);

/** Progreso de entrada 0→1 con resorte amortiguado (sin rebotes exagerados). */
export function useEnter(delayFrames = 0, durationSec = 0.45): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delayFrames, fps, config: { damping: 200, mass: 0.8 }, durationInFrames: Math.round(durationSec * fps) });
}

/** Opacidad de salida en los últimos frames de la secuencia. */
export function useExit(totalFrames: number, outFrames = 6): number {
  const frame = useCurrentFrame();
  return interpolate(frame, [totalFrames - outFrames, totalFrames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
}

/** Flecha SVG que se dibuja progresivamente. */
export const Arrow: React.FC<{ theme: Theme; width: number; progress: number; color?: string; vertical?: boolean }> = ({ theme, width, progress, color, vertical }) => {
  const len = width - 30;
  const c = color ?? theme.c.gold;
  return (
    <svg width={vertical ? 60 : width} height={vertical ? width : 60} viewBox={vertical ? `0 0 60 ${width}` : `0 0 ${width} 60`}>
      {vertical ? (
        <>
          <line x1={30} y1={4} x2={30} y2={4 + len * progress} stroke={c} strokeWidth={8} strokeLinecap="round" />
          {progress > 0.92 && <path d={`M10 ${len - 10} L30 ${len + 18} L50 ${len - 10}`} stroke={c} strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
        </>
      ) : (
        <>
          <line x1={4} y1={30} x2={4 + len * progress} y2={30} stroke={c} strokeWidth={8} strokeLinecap="round" />
          {progress > 0.92 && <path d={`M${len - 10} 10 L${len + 18} 30 L${len - 10} 50`} stroke={c} strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
        </>
      )}
    </svg>
  );
};

/** Barra de progreso horizontal (porcentajes y enumeraciones). */
export const ProgressBar: React.FC<{ theme: Theme; value: number; width: number; height?: number; track?: string; fill?: string }> = ({ theme, value, width, height = 18, track, fill }) => (
  <div style={{ width, height, borderRadius: height, background: track ?? 'rgba(23,23,23,0.12)', overflow: 'hidden' }}>
    <div style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', borderRadius: height, background: fill ?? theme.c.gold }} />
  </div>
);

/** Formatea el valor intermedio de un contador manteniendo el formato de la cifra final. */
export function countUpDisplay(display: string, value: number, p: number): string {
  const m = display.match(/^(\$?)([\d.,]+)(%?)(.*)$/);
  if (!m) return display;
  const target = Number(m[2]!.replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0) return display;
  const decimals = (m[2]!.split('.')[1] ?? '').length;
  const cur = target * p;
  const txt = cur.toLocaleString('es-MX', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  void value;
  return `${m[1]}${txt}${m[3]}${m[4]}`;
}
