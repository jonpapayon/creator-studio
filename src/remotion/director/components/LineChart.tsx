import React from 'react';
import { scaleLinear } from 'd3-scale';
import { curveMonotoneX, line } from 'd3-shape';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene, SceneData } from '../../../shared/storyboard';
import { formatNumber } from './Counter';
import { bodyType, cueFrames, easeInOut, Headline, headlineBand, labelType, progress, useEnter, useScene } from '../kit';

/** Cifra compacta para ejes y rótulos (12 400 → 12.4 mil / 12.4k). */
export function compact(v: number, lang: 'es' | 'en'): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${formatNumber(v / 1e9, 1, lang)}${lang === 'es' ? ' mil M' : 'B'}`;
  if (a >= 1e6) return `${formatNumber(v / 1e6, 1, lang)} M`;
  if (a >= 1e4) return `${formatNumber(v / 1e3, a >= 1e5 ? 0 : 1, lang)}${lang === 'es' ? ' mil' : 'k'}`;
  return formatNumber(v, a >= 100 ? 0 : 1, lang);
}

/** Unidad legible junto a la cifra (años, %, US$…), si la fuente la da corta. */
export function unitSuffix(unit: string | null): string {
  if (!unit) return '';
  if (unit === '%') return '%';
  return unit.length <= 6 ? ` ${unit}` : '';
}

/**
 * Evolución con datos reales (OWID / Banco Mundial): una línea por país que se dibuja de izquierda a derecha;
 * la primera serie va en el color principal y las demás en tinta atenuada. Al final de cada línea, su nombre y
 * su último valor. Todo número sale de `data` (con fuente y año); el componente no inventa nada.
 */
export const LineChart: React.FC<{ scene: Scene; data: SceneData | null | undefined; lang: 'es' | 'en' }> = ({ scene, data, lang }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const head = <Headline text={scene.onScreenText} emphasis={scene.visual.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />;
  const appear = useEnter(6);
  if (!data || !data.series.length) return head;
  const series = data.series.slice(0, 6);
  const all = series.flatMap((s) => s.points);
  const xs = all.map((pt) => pt.x);
  const ys = all.map((pt) => pt.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  // Eje desde cero si los datos son positivos y no quedan aplastados; si no, margen alrededor del rango
  const fromZero = lo >= 0 && lo < hi * 0.6;
  const top = content.y + band.height + 70 * u;
  const bottom = content.y + content.h - 110 * u;
  const labelW = (vertical ? 250 : 300) * u;
  const left = content.x + 10 * u;
  const right = content.x + content.w - labelW;
  const X = scaleLinear().domain([x0, x1 === x0 ? x0 + 1 : x1]).range([left, right]);
  const Y = scaleLinear()
    .domain([fromZero ? 0 : lo - (hi - lo) * 0.08, hi + (hi - lo || Math.abs(hi) || 1) * 0.06])
    .range([bottom, top])
    .nice(4);
  const ticks = Y.ticks(4);
  const path = line<{ x: number; y: number }>()
    .x((pt) => X(pt.x))
    .y((pt) => Y(pt.y))
    .curve(curveMonotoneX);
  // Dibujo: empieza tras el titular y termina hacia el 60 % de la escena; los rótulos llegan al final del trazo
  const drawFrom = 14;
  const drawTo = Math.max(drawFrom + fps, Math.round(durationInFrames * 0.6));
  const draw = progress(frame, drawFrom, drawTo, easeInOut);
  const nameCues = cueFrames(
    series.map((s) => s.name),
    words,
    fps,
    durationInFrames,
    drawTo - 6,
  );
  const unit = unitSuffix(data.unit);
  const strokeW = (style.fonts.displayWeight <= 400 ? 4 : 6) * u;
  // Rótulos finales sin solaparse: ordenados por altura y separados al menos una línea
  const ends = series
    .map((s, i) => {
      const last = s.points.reduce((a, b) => (b.x > a.x ? b : a));
      return { i, s, last, y: Y(last.y) };
    })
    .sort((a, b) => a.y - b.y);
  const gap = 78 * u;
  for (let k = 1; k < ends.length; k++) ends[k]!.y = Math.max(ends[k]!.y, ends[k - 1]!.y + gap);
  const year = Math.max(...series.map((s) => s.points.reduce((a, b) => (b.x > a.x ? b : a)).x));
  return (
    <>
      {head}
      <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: appear }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={right} y1={Y(t)} y2={Y(t)} stroke={p.ink} strokeOpacity={t === 0 ? 0.35 : 0.1} strokeWidth={2 * u} />
            <text x={left} y={Y(t) - 10 * u} style={{ ...labelType(style, 22 * u) }} fill={p.muted}>
              {Number.isInteger(t) && Math.abs(t) < 1e4 ? formatNumber(t, 0, lang) : compact(t, lang)}
              {t === ticks[ticks.length - 1] ? unit : ''}
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <path
            key={s.code}
            d={path(s.points) ?? ''}
            fill="none"
            stroke={i === 0 ? p.primary : p.ink}
            strokeOpacity={i === 0 ? 1 : 0.42}
            strokeWidth={i === 0 ? strokeW : strokeW * 0.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={1 - draw}
          />
        ))}
        {ends.map(({ i, last }) => {
          const k = progress(frame, drawTo - 4, drawTo + 8);
          return <circle key={i} cx={X(last.x)} cy={Y(last.y)} r={(i === 0 ? 11 : 8) * u * k} fill={i === 0 ? p.primary : p.ink} fillOpacity={i === 0 ? 1 : 0.6} />;
        })}
      </svg>
      {ends.map(({ i, s, last, y }) => {
        const e = progress(frame, nameCues[i]!, nameCues[i]! + 10);
        return (
          <div key={s.code} style={{ position: 'absolute', left: right + 26 * u, top: y - 34 * u, width: labelW - 30 * u, opacity: e, transform: `translateX(${(1 - e) * 16 * u}px)` }}>
            <div style={{ fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: 44 * u, lineHeight: 1, color: i === 0 ? p.primary : p.ink, fontVariantNumeric: 'tabular-nums' }}>
              {compact(last.y, lang)}
              <span style={{ fontSize: 26 * u }}>{unit}</span>
            </div>
            <div style={{ ...bodyType(style, 24 * u), marginTop: 6 * u, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div>
          </div>
        );
      })}
      <div style={{ position: 'absolute', left, top: bottom + 16 * u, width: right - left, display: 'flex', justifyContent: 'space-between', ...labelType(style, 24 * u), opacity: appear }}>
        <span>{x0}</span>
        <span>{x1}</span>
      </div>
      <div style={{ position: 'absolute', left: content.x, top: bottom + 60 * u, width: content.w, ...labelType(style, 20 * u), opacity: appear }}>
        {lang === 'es' ? 'Fuente' : 'Source'}: {data.source} · {year} · {data.license}
      </div>
    </>
  );
};
