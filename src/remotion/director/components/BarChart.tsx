import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { formatNumber } from './Counter';
import { bodyType, easeOut, Headline, headlineBand, labelType, lerp, progress, sceneCues, uiRadius, useEnter, useScene } from '../kit';

/**
 * Gráfico de barras horizontales: barras que crecen escalonadas con su cifra contando y la mayor
 * resaltada. items = etiquetas · series = valores (fuente obligatoria) · suffix = unidad.
 */
export const BarChart: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const max = Math.max(...v.series, 1e-9);
  const top = content.y + band.height + 50 * u;
  const bottom = content.y + content.h - 70 * u;
  const n = v.items.length;
  const rowH = Math.min(190 * u, (bottom - top) / n);
  const barH = rowH * 0.42;
  const best = v.series.indexOf(max);
  const decimals = Math.min(1, Math.max(...v.series.map((x) => (String(x).split('.')[1] ?? '').length)));
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      {v.items.map((label, i) => {
        const at = plan.frames[i]!;
        const e = useEnter(at);
        const grow = progress(frame, at, at + Math.round(fps * 0.9), easeOut);
        const value = v.series[i] ?? 0;
        const w = (content.w - 20 * u) * (value / max) * grow;
        const y = top + i * rowH;
        const hl = i === best;
        return (
          <div key={i} style={{ position: 'absolute', left: content.x, top: y, width: content.w, opacity: e }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 * u }}>
              <span style={{ ...bodyType(style, 36 * u) }}>{label}</span>
              <span style={{ fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: 48 * u, color: hl ? p.primary : p.ink, fontVariantNumeric: 'tabular-nums' }}>
                {v.prefix ?? ''}
                {formatNumber(value * grow, decimals, lang)}
                {v.suffix ?? ''}
              </span>
            </div>
            <div style={{ position: 'relative', height: barH, width: content.w - 20 * u, backgroundColor: outline ? 'transparent' : `${p.ink}10`, borderRadius: uiRadius(style, u, 0.4) }}>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  height: barH,
                  width: Math.max(0, w),
                  backgroundColor: hl ? p.primary : style.surface.kind === 'hud' ? `${p.primary}55` : p.ink,
                  border: outline ? `${5 * u}px solid ${p.ink}` : 'none',
                  boxShadow: outline && hl ? `${8 * u}px ${8 * u}px 0 ${p.ink}` : style.surface.kind === 'hud' && hl ? `0 0 ${20 * u}px ${p.primary}66` : 'none',
                  borderRadius: uiRadius(style, u, 0.4),
                  boxSizing: 'border-box',
                  transform: `scaleY(${lerp(e, 0.5, 1)})`,
                }}
              />
            </div>
          </div>
        );
      })}
      {v.source && (
        <div style={{ position: 'absolute', left: content.x, top: bottom + 24 * u, ...labelType(style, 24 * u) }}>
          {lang === 'es' ? 'Fuente' : 'Source'}: {v.source}
        </div>
      )}
    </>
  );
};
