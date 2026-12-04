import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Visual } from '../../../shared/storyboard';
import { displayType, Emphasis, labelType, lerp, progress, useEnter, useScene } from '../kit';

/** Formato de cifra con separadores del idioma, respetando los decimales del valor. */
export function formatNumber(v: number, decimals: number, lang: 'es' | 'en' = 'es'): string {
  // Convención mexicana (audiencia principal): 1,000 y 33.3
  return v.toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: Math.abs(v) >= 1000 });
}

/** Etiqueta y fuente verificable del dato (compartido por contador y barra). */
export const DataMeta: React.FC<{ visual: Visual; lang: 'es' | 'en'; align?: 'left' | 'center'; delay: number }> = ({ visual, lang, align = 'left', delay }) => {
  const { style, layout } = useScene();
  const u = layout.u;
  const e = useEnter(delay);
  return (
    <div style={{ opacity: e, transform: `translateY(${lerp(e, 20 * u, 0)}px)`, textAlign: align }}>
      {visual.label && <div style={{ fontFamily: style.fonts.text, fontWeight: style.id === 'documentary' ? 500 : 700, fontSize: 46 * u, color: style.palette.ink, textTransform: style.type.transform }}>{visual.label}</div>}
      {visual.source && (
        <div style={{ marginTop: 14 * u, ...labelType(style, 28 * u) }}>
          {lang === 'es' ? 'Fuente' : 'Source'}: {visual.source}
        </div>
      )}
    </div>
  );
};

/**
 * Animated counter: cifra protagonista que cuenta hasta su valor.
 * Anillo que se dibuja (Explainer: grueso y redondeado · Digital: escala de marcas · Documentary: filete fino);
 * en Brutalist, cifra gigante a sangre con una barra maciza.
 */
export const Counter: React.FC<{ text: string; visual: Visual; lang: 'es' | 'en' }> = ({ text, visual, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const kind = style.surface.kind;
  const value = visual.value ?? 0;
  const decimals = Math.min(2, (String(value).split('.')[1] ?? '').length);
  const countDur = Math.round((kind === 'rule' ? 1.8 : kind === 'outline' ? 0.9 : 1.3) * fps);
  const count = progress(frame, 6, 6 + countDur);
  const ring = progress(frame, 2, 2 + Math.round(1.5 * fps));
  const head = useEnter(0);
  const display = formatNumber(value * count, decimals, lang);
  const digits = display.length + (visual.suffix?.length ?? 0) * 0.6;
  const numFont: React.CSSProperties = { fontFamily: style.fonts.numeric, fontWeight: style.id === 'documentary' ? 400 : Math.max(700, style.fonts.displayWeight), fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'baseline', color: p.primary };
  // Las condensadas (Anton) ya son estrechas: con el tracking negativo de las demás, las cifras se montan
  const condensed = /anton|bebas|oswald/i.test(style.fonts.numeric);
  const affixes = (size: number, children: React.ReactNode) => (
    <>
      {visual.prefix && <span style={{ fontSize: size * 0.5, marginRight: 8 * u }}>{visual.prefix}</span>}
      {children}
      {visual.suffix && <span style={{ fontSize: size * 0.45, marginLeft: 8 * u }}>{visual.suffix}</span>}
    </>
  );

  if (kind === 'outline') {
    // Brutalist: tipografía como imagen, sin anillo
    const numSize = Math.round(Math.min(380, 1500 / Math.max(2.5, digits)) * u);
    const bar = progress(frame, 4, 4 + countDur, (x) => 1 - Math.pow(1 - x, 4));
    return (
      <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 30 * u }}>
        <div style={{ ...displayType(style, 66 * u), opacity: head, transform: `translateY(${(1 - head) * 30 * u}px)` }}>
          <Emphasis text={text} emphasis={visual.emphasis} />
        </div>
        <div style={{ ...numFont, color: p.ink, fontSize: numSize, lineHeight: 0.86, letterSpacing: (condensed ? -0.01 : -0.06) * numSize }}>{affixes(numSize, display)}</div>
        <div style={{ height: 34 * u, width: `${bar * 100}%`, backgroundColor: p.primary, border: `${6 * u}px solid ${p.ink}` }} />
        <DataMeta visual={visual} lang={lang} delay={Math.round(0.7 * fps)} />
      </div>
    );
  }

  const ringSize = Math.min(content.w, content.h * 0.62) * 0.92;
  const sw = (kind === 'rule' ? 4 : kind === 'hud' ? 8 : 22) * u;
  const r = ringSize / 2 - 16 * u;
  const C = 2 * Math.PI * r;
  const numSize = Math.round(Math.min(260, 1250 / Math.max(3, digits)) * u * (kind === 'hud' ? 0.86 : 1));
  return (
    <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 34 * u }}>
      <div style={{ ...displayType(style, 64 * u), lineHeight: 1.08, textAlign: 'center', opacity: head, transform: `translateY(${lerp(head, 30 * u, 0)}px)` }}>
        <Emphasis text={text} emphasis={visual.emphasis} />
      </div>
      <div style={{ position: 'relative', width: ringSize, height: ringSize, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width={ringSize} height={ringSize} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', overflow: 'visible' }}>
          {kind === 'hud' ? (
            <>
              <circle cx={ringSize / 2} cy={ringSize / 2} r={r + 26 * u} fill="none" stroke={p.primary} strokeOpacity={0.25} strokeWidth={2 * u} />
              <circle cx={ringSize / 2} cy={ringSize / 2} r={r} fill={`${p.surface}CC`} stroke={p.muted} strokeOpacity={0.5} strokeWidth={14 * u} strokeDasharray={`${2 * u} ${C / 72 - 2 * u}`} />
              <circle cx={ringSize / 2} cy={ringSize / 2} r={r} fill="none" stroke={p.primary} strokeWidth={sw} strokeDasharray={C} strokeDashoffset={C * (1 - ring * 0.78)} style={{ filter: `drop-shadow(0 0 ${8 * u}px ${p.primary})` }} />
            </>
          ) : (
            <>
              <circle cx={ringSize / 2} cy={ringSize / 2} r={r} fill={kind === 'rule' ? 'none' : p.surface} stroke={p.ink} strokeOpacity={kind === 'rule' ? 0.15 : 0.06} strokeWidth={sw} />
              <circle cx={ringSize / 2} cy={ringSize / 2} r={r} fill="none" stroke={kind === 'rule' ? p.primary : p.accent} strokeWidth={sw} strokeLinecap={kind === 'rule' ? 'butt' : 'round'} strokeDasharray={C} strokeDashoffset={C * (1 - ring * 0.78)} />
            </>
          )}
        </svg>
        <div style={{ position: 'relative', ...numFont, fontSize: numSize, letterSpacing: (condensed ? -0.01 : kind === 'hud' ? -0.07 : -0.05) * numSize }}>{affixes(numSize, display)}</div>
      </div>
      <DataMeta visual={visual} lang={lang} align="center" delay={Math.round(0.9 * fps)} />
    </div>
  );
};
