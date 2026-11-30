import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { SAFE, type Theme } from '../brand/theme';
import { ProgressBar, easeOut, useEnter, useExit } from './primitives';

const TopZone: React.FC<{ children: React.ReactNode; total: number }> = ({ children, total }) => {
  const e = useEnter(0, 0.4);
  const x = useExit(total, 6);
  return (
    <div style={{ position: 'absolute', left: SAFE.left + 20, right: SAFE.right, top: SAFE.top - 10, opacity: e * x, transform: `translateY(${(1 - e) * -24}px)` }}>
      {children}
    </div>
  );
};

/** Etiqueta (píldora negra con punto dorado). */
export const LabelGraphic: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => (
  <TopZone total={total}>
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 20, background: 'rgba(23,23,23,0.92)', borderRadius: 60, padding: '22px 40px' }}>
      {typeof props.index === 'number' ? (
        <span style={{ fontFamily: theme.display, fontSize: 58, color: theme.c.gold, lineHeight: 1 }}>{props.index}</span>
      ) : (
        <span style={{ width: 16, height: 16, borderRadius: 16, background: theme.c.gold }} />
      )}
      <span style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 44, color: theme.c.ivory }}>{String(props.text ?? '')}</span>
    </div>
  </TopZone>
);

/** Progreso de enumeración: "2 de 3" con barra segmentada. */
export const ProgressGraphic: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const idx = Number(props.index ?? 1);
  const of = Math.max(idx, Number(props.total ?? idx));
  const p = useEnter(4, 0.6);
  return (
    <TopZone total={total}>
      <div style={{ background: 'rgba(23,23,23,0.92)', borderRadius: 32, padding: '28px 40px', display: 'inline-block', minWidth: 520 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 18 }}>
          <span style={{ fontFamily: theme.display, fontSize: 72, color: theme.c.gold, lineHeight: 1 }}>{idx}</span>
          <span style={{ fontFamily: theme.text, fontWeight: 600, fontSize: 34, color: theme.c.gray }}>de {of}</span>
          <span style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 42, color: theme.c.ivory, marginLeft: 12 }}>{String(props.text ?? '')}</span>
        </div>
        <div style={{ marginTop: 18 }}>
          <ProgressBar theme={theme} value={((idx - 1) + p) / of} width={700} height={12} track="rgba(241,237,227,0.18)" />
        </div>
      </div>
    </TopZone>
  );
};

/** Tarjeta de información / síntesis. */
export const InfoCard: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => (
  <TopZone total={total}>
    <div style={{ background: theme.c.ivory, borderRadius: 28, padding: '26px 36px', maxWidth: 760, boxShadow: '0 20px 50px rgba(0,0,0,0.25)', borderLeft: `10px solid ${theme.c.gold}` }}>
      <div style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 30, letterSpacing: 4, textTransform: 'uppercase', color: theme.c.gold }}>{String(props.kicker ?? '')}</div>
      <div style={{ fontFamily: theme.display, fontSize: 52, lineHeight: 1.1, color: theme.c.black, marginTop: 8 }}>{String(props.text ?? '')}</div>
    </div>
  </TopZone>
);

/** Palabra destacada con subrayado dorado que se dibuja. */
export const HighlightWord: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = useEnter(0, 0.35);
  const line = interpolate(frame, [Math.round(0.15 * fps), Math.round(0.6 * fps)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: easeOut });
  return (
    <TopZone total={total}>
      <div style={{ display: 'inline-block', transform: `scale(${0.92 + 0.08 * e})`, transformOrigin: 'left center' }}>
        <div style={{ fontFamily: theme.display, fontSize: 120, color: theme.c.ivory, lineHeight: 1, textShadow: '0 6px 30px rgba(0,0,0,0.45)' }}>{String(props.word ?? '')}</div>
        <div style={{ height: 10, width: `${line * 100}%`, background: theme.c.gold, borderRadius: 10, marginTop: 10 }} />
      </div>
    </TopZone>
  );
};

/** Firma de marca al inicio del video. */
export const BrandTitle: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const e = useEnter(0, 0.6);
  const t = useEnter(8, 0.6);
  const dark = props.dark === true;
  const ink = dark ? theme.c.black : theme.c.ivory;
  const shadow = dark ? 'none' : '0 2px 16px rgba(0,0,0,0.55)';
  return (
    <TopZone total={total}>
      <div style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 34, letterSpacing: 9, color: ink, textShadow: shadow }}>{String(props.name ?? '')}</div>
      <div style={{ height: 4, width: 120 * e, background: theme.c.gold, margin: '14px 0' }} />
      <div style={{ fontFamily: theme.display, fontStyle: 'italic', fontSize: 40, color: ink, opacity: t, textShadow: shadow }}>{String(props.tagline ?? '')}</div>
    </TopZone>
  );
};
