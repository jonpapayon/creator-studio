import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { formatNumber } from './Counter';
import { bodyType, Headline, headlineBand, labelType, lerp, progress, rand, sceneCues, useEnter, useScene } from '../kit';

/**
 * Embudo con fugas: clientes (puntos) que caen por las etapas; en cada etapa algunos se salen
 * por los lados y se pierden. items = etapas (3-4) · series = cifras por etapa (opcional, con fuente).
 */
export const Funnel: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const n = v.items.length;
  const top = content.y + band.height + 40 * u;
  const bottom = content.y + content.h - (v.source ? 60 * u : 10 * u);
  const stageH = (bottom - top) / n;
  const fw = vertical ? content.w * 0.62 : content.w * 0.42;
  const fx = vertical ? content.x : content.x + content.w * 0.08;
  const cx = fx + fw / 2;
  const widthAt = (k: number) => fw * (1 - (0.7 * k) / n); // k: 0..n
  const enters = v.items.map((_, i) => useEnter(plan.frames[i]!));
  // Partículas: caen etapa a etapa; cada una se fuga en una etapa (o llega al final)
  const P = 28;
  const stageFrames = Math.round(fps * 0.42);
  const firstDrop = plan.frames[n - 1]! + 4;
  const sw = (outline ? 6 : style.surface.kind === 'hud' ? 2 : 3) * u;
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <svg width={layout.content.x * 2 + content.w} height={content.y + content.h + 200 * u} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {v.items.map((_, i) => {
          const e = enters[i]!;
          const y0 = top + i * stageH;
          const y1 = y0 + stageH - 14 * u;
          const w0 = widthAt(i);
          const w1 = widthAt(i + 1);
          const last = i === n - 1;
          const fill = last ? p.primary : style.surface.kind === 'hud' ? `${p.primary}14` : i % 2 === 0 ? p.surface : p.background;
          return (
            <polygon
              key={i}
              points={`${cx - w0 / 2},${y0} ${cx + w0 / 2},${y0} ${cx + w1 / 2},${y1} ${cx - w1 / 2},${y1}`}
              fill={fill}
              stroke={outline ? p.ink : p.primary}
              strokeOpacity={outline ? 1 : 0.7}
              strokeWidth={sw}
              opacity={e}
              transform={`translate(0 ${lerp(e, -30 * u, 0)})`}
            />
          );
        })}
        {Array.from({ length: P }, (_, k) => {
          const born = firstDrop + Math.round(k * (fps * 0.16));
          const t = (frame - born) / stageFrames; // etapas recorridas
          if (t < 0) return null;
          const leakStage = Math.floor(rand(k + 3) * (n + 1.3)); // >= n: llega al final
          const converted = leakStage >= n;
          const jitter = (rand(k * 7.3) - 0.5) * 0.5;
          if (!converted && t > leakStage + 0.5) {
            // Fuga lateral: sale disparada y cae fuera
            const lt = t - leakStage - 0.5;
            const side = rand(k * 1.9) > 0.5 ? 1 : -1;
            const y = top + (leakStage + 0.5) * stageH + lt * lt * 60 * u * 8;
            const x = cx + side * (widthAt(leakStage + 0.5) / 2 + lt * 220 * u);
            if (lt > 2.2) return null;
            return <rect key={k} x={x - 9 * u} y={y - 9 * u} width={18 * u} height={18 * u} fill={p.primary} opacity={Math.max(0, 1 - lt / 2.2)} transform={`rotate(${lt * 180} ${x} ${y})`} />;
          }
          const yStage = Math.min(t, converted ? n + 0.6 : leakStage + 0.5);
          const y = top + yStage * stageH;
          const x = cx + jitter * widthAt(Math.min(n, yStage));
          if (converted && t > n + 1.5) return null;
          return <circle key={k} cx={x} cy={y} r={13 * u} stroke={p.ink} strokeWidth={converted && t > n ? 3 * u : 0} fill={converted && t > n ? highlight(style) : p.ink} opacity={converted && t > n + 0.6 ? Math.max(0, 1 - (t - n - 0.6)) : 1} />;
        })}
      </svg>
      {v.items.map((label, i) => {
        const e = enters[i]!;
        const y = top + i * stageH + (stageH - 14 * u) / 2;
        const x = fx + fw + 36 * u;
        const value = v.series[i];
        const cnt = progress(frame, plan.frames[i]!, plan.frames[i]! + 20);
        return (
          <div key={i} style={{ position: 'absolute', left: x, top: y, width: content.x + content.w - x, transform: `translateY(-50%) translateX(${lerp(e, 30 * u, 0)}px)`, opacity: e }}>
            {value !== undefined && (
              <div style={{ fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: 64 * u, lineHeight: 1, color: i === n - 1 ? p.primary : p.ink, fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(value * cnt, 0, lang)}
                {v.suffix ?? ''}
              </div>
            )}
            <div style={{ ...bodyType(style, 36 * u), lineHeight: 1.05 }}>{label}</div>
          </div>
        );
      })}
      {v.source && (
        <div style={{ position: 'absolute', left: content.x, top: content.y + content.h - 40 * u, ...labelType(style, 24 * u) }}>
          {lang === 'es' ? 'Fuente' : 'Source'}: {v.source}
        </div>
      )}
    </>
  );
};

const highlight = (style: { palette: { accent: string; ink: string; surface: string } }) => (style.palette.accent.toLowerCase() === style.palette.ink.toLowerCase() ? style.palette.surface : style.palette.accent);
