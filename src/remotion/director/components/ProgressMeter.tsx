import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Visual } from '../../../shared/storyboard';
import { DataMeta, formatNumber } from './Counter';
import { displayType, Emphasis, lerp, progress, useEnter, useScene } from '../kit';

/**
 * Progress bar: proporción 0-100 con barra que se llena, cifra que la acompaña y fuente.
 * Barra según el estilo: píldora con degradado (Explainer), bloque con borde y sombra dura (Brutalist),
 * celdas segmentadas que se encienden (Digital) o filete fino con marcador (Documentary).
 */
export const ProgressMeter: React.FC<{ text: string; visual: Visual; lang: 'es' | 'en' }> = ({ text, visual, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const kind = style.surface.kind;
  const value = Math.max(0, Math.min(100, visual.value ?? 0));
  const fill = progress(frame, 12, 12 + Math.round((kind === 'rule' ? 2 : 1.4) * fps));
  const head = useEnter(0);
  const bar = useEnter(6);
  const pct = value * fill;
  const numSize = (kind === 'outline' ? 190 : 150) * u;
  return (
    <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 56 * u }}>
      <div style={{ ...displayType(style, 86 * u), opacity: head, transform: `translateY(${lerp(head, 30 * u, 0)}px)` }}>
        <Emphasis text={text} emphasis={visual.emphasis} />
      </div>
      <div style={{ opacity: bar }}>
        <div style={{ fontFamily: style.fonts.numeric, fontWeight: style.id === 'documentary' ? 400 : Math.max(700, style.fonts.displayWeight), fontSize: numSize, lineHeight: 1, letterSpacing: (kind === 'hud' ? -0.07 : -0.04) * numSize, color: kind === 'outline' ? p.ink : p.primary, fontVariantNumeric: 'tabular-nums', marginBottom: 16 * u }}>
          {formatNumber(pct, Number.isInteger(value) ? 0 : 1, lang)}
          <span style={{ fontSize: numSize * 0.53 }}>%</span>
        </div>
        <Bar pct={pct} />
      </div>
      <DataMeta visual={visual} lang={lang} delay={Math.round(1.1 * fps)} />
    </div>
  );
};

const Bar: React.FC<{ pct: number }> = ({ pct }) => {
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  switch (style.surface.kind) {
    case 'outline': {
      const h = 110 * u;
      return (
        <div style={{ position: 'relative', height: h, border: `${6 * u}px solid ${p.ink}`, backgroundColor: p.surface, boxShadow: `${10 * u}px ${10 * u}px 0 ${p.ink}` }}>
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, backgroundColor: p.primary, borderRight: pct > 0 && pct < 100 ? `${6 * u}px solid ${p.ink}` : undefined }} />
        </div>
      );
    }
    case 'hud': {
      const cells = 20;
      return (
        <div style={{ display: 'flex', gap: 6 * u, height: 64 * u }}>
          {Array.from({ length: cells }, (_, i) => {
            const on = Math.max(0, Math.min(1, pct / (100 / cells) - i));
            return <div key={i} style={{ flex: 1, borderRadius: 2 * u, backgroundColor: on >= 1 ? p.primary : `${p.primary}1A`, border: `${1.5 * u}px solid ${p.primary}44`, opacity: on > 0 && on < 1 ? 0.5 + on * 0.5 : 1, boxShadow: on >= 1 ? `0 0 ${10 * u}px ${p.primary}55` : 'none' }} />;
          })}
        </div>
      );
    }
    case 'rule': {
      const h = 8 * u;
      return (
        <div style={{ position: 'relative', height: 28 * u, display: 'flex', alignItems: 'center' }}>
          <div style={{ position: 'absolute', left: 0, right: 0, height: h, backgroundColor: p.ink, opacity: 0.18 }} />
          <div style={{ position: 'absolute', left: 0, width: `${pct}%`, height: h, backgroundColor: p.primary }} />
          <div style={{ position: 'absolute', left: `calc(${pct}% - ${14 * u}px)`, width: 28 * u, height: 28 * u, borderRadius: '50%', backgroundColor: p.primary }} />
        </div>
      );
    }
    default: {
      const barH = 96 * u;
      return (
        <div style={{ position: 'relative', height: barH, borderRadius: barH / 2, backgroundColor: p.surface, boxShadow: `inset 0 0 0 ${3 * u}px ${p.ink}14`, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: barH / 2, background: `linear-gradient(90deg, ${p.primary}, ${p.primary} 70%, ${p.accent})` }} />
        </div>
      );
    }
  }
};
