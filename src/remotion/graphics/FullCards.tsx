import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { SAFE, type Theme } from '../brand/theme';
import { Arrow, ProgressBar, countUpDisplay, easeOut, useEnter, useExit } from './primitives';

/** Fondo editorial común: marfil con textura de líneas sutil y firma dorada. */
const Paper: React.FC<{ theme: Theme; children: React.ReactNode; total: number }> = ({ theme, children, total }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const slide = interpolate(frame, [0, Math.round(0.25 * fps)], [60, 0], { extrapolateRight: 'clamp', easing: easeOut });
  const opacity = interpolate(frame, [0, Math.round(0.18 * fps)], [0, 1], { extrapolateRight: 'clamp' }) * useExit(total, 4);
  return (
    <AbsoluteFill style={{ backgroundColor: theme.c.ivory, opacity }}>
      <AbsoluteFill style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgba(23,23,23,0.035) 0px, rgba(23,23,23,0.035) 1px, transparent 1px, transparent 64px)' }} />
      <div style={{ position: 'absolute', left: 90, top: SAFE.top, width: 90, height: 6, background: theme.c.gold }} />
      <AbsoluteFill style={{ transform: `translateY(${slide}px)`, padding: `${SAFE.top + 60}px ${SAFE.right}px ${SAFE.bottom + 260}px 90px`, justifyContent: 'center' }}>
        {children}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Cifra animada: contador + etiqueta + barra si es porcentaje. */
export const NumberCard: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const display = String(props.display ?? '');
  const label = String(props.label ?? '');
  const progress = typeof props.progress === 'number' ? props.progress : null;
  const p = useEnter(4, 0.8);
  const labelIn = useEnter(10, 0.4);
  return (
    <Paper theme={theme} total={total}>
      <div style={{ fontFamily: theme.display, fontSize: display.length > 9 ? 150 : 230, lineHeight: 1, color: theme.c.black, letterSpacing: -4 }}>
        {countUpDisplay(display, Number(props.value ?? 0), p)}
      </div>
      {progress !== null && (
        <div style={{ marginTop: 40 }}>
          <ProgressBar theme={theme} value={(progress / 100) * p} width={820} height={22} />
        </div>
      )}
      {label && (
        <div style={{ marginTop: 44, fontFamily: theme.text, fontWeight: 600, fontSize: 56, lineHeight: 1.15, color: theme.c.gray, opacity: labelIn, transform: `translateY(${(1 - labelIn) * 20}px)`, maxWidth: 820 }}>
          {label}
        </div>
      )}
    </Paper>
  );
};

/** Comparación de dos cifras con barras proporcionales. */
export const ComparisonCard: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const left = props.left as { value: number; display: string; label: string };
  const right = props.right as { value: number; display: string; label: string };
  const max = Math.max(left.value, right.value, 1);
  const p = useEnter(4, 0.7);
  const Row: React.FC<{ d: typeof left; color: string; delay: number }> = ({ d, color, delay }) => {
    const e = useEnter(delay, 0.6);
    return (
      <div style={{ marginBottom: 56, opacity: e }}>
        <div style={{ fontFamily: theme.display, fontSize: 120, color: theme.c.black, lineHeight: 1 }}>{d.display}</div>
        <div style={{ margin: '18px 0', width: 820 * (d.value / max) * e, height: 26, borderRadius: 26, background: color }} />
        {d.label && <div style={{ fontFamily: theme.text, fontWeight: 600, fontSize: 44, color: theme.c.gray }}>{d.label}</div>}
      </div>
    );
  };
  return (
    <Paper theme={theme} total={total}>
      {Boolean(props.title) && <div style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 40, letterSpacing: 4, textTransform: 'uppercase', color: theme.c.gold, marginBottom: 50, opacity: p }}>{String(props.title)}</div>}
      <Row d={left} color={theme.c.gray} delay={6} />
      <Row d={right} color={theme.c.gold} delay={14} />
    </Paper>
  );
};

/** Diagrama causa → efecto con flecha dibujada. */
export const DiagramCard: React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }> = ({ theme, total, props }) => {
  const a = useEnter(2, 0.5);
  const arrow = useEnter(10, 0.6);
  const b = useEnter(20, 0.5);
  const node = (text: string, e: number, dark: boolean) => (
    <div style={{ opacity: e, transform: `scale(${0.94 + 0.06 * e})`, background: dark ? theme.c.black : '#fff', color: dark ? theme.c.ivory : theme.c.black, borderRadius: 28, padding: '44px 50px', fontFamily: theme.display, fontSize: 76, lineHeight: 1.05, boxShadow: '0 20px 40px rgba(23,23,23,0.12)', maxWidth: 820 }}>
      {text}
    </div>
  );
  return (
    <Paper theme={theme} total={total}>
      {node(String(props.from ?? ''), a, false)}
      <div style={{ display: 'flex', alignItems: 'center', gap: 24, margin: '30px 0 30px 60px' }}>
        <Arrow theme={theme} width={170} progress={arrow} vertical />
        <div style={{ fontFamily: theme.text, fontWeight: 700, fontSize: 38, letterSpacing: 3, textTransform: 'uppercase', color: theme.c.gold, opacity: arrow }}>{String(props.connector ?? '')}</div>
      </div>
      {node(String(props.to ?? ''), b, true)}
    </Paper>
  );
};
