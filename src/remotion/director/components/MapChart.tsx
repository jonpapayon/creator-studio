import React from 'react';
import { geoEqualEarth, geoPath } from 'd3-geo';
import type { FeatureCollection, Geometry } from 'geojson';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene, SceneData } from '../../../shared/storyboard';
import WORLD from '../geo/countries-110m.json';
import { compact, unitSuffix } from './LineChart';
import { bodyType, cueFrames, easeInOut, Headline, headlineBand, labelType, lerp, progress, useEnter, useScene } from '../kit';

type World = FeatureCollection<Geometry, { name: string }>;
const world = WORLD as unknown as World;

/**
 * Mapa con datos reales: el mundo en tinta tenue y los países del dato encendidos uno a uno (cuando la
 * narración los nombra), con su último valor. El encuadre se ajusta a esos países con aire alrededor;
 * con agregados (mundo) o países muy dispersos se ve el planeta entero. Lento acercamiento de cámara.
 */
export const MapChart: React.FC<{ scene: Scene; data: SceneData | null | undefined; lang: 'es' | 'en' }> = ({ scene, data, lang }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const appear = useEnter(4);
  const head = <Headline text={scene.onScreenText} emphasis={scene.visual.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />;
  if (!data || !data.series.length) return head;
  const top = content.y + band.height + 40 * u;
  const bottom = content.y + content.h - 80 * u;
  const box = { x: content.x, y: top, w: content.w, h: bottom - top };
  const lit = data.series
    .map((s) => ({ s, f: world.features.find((f) => f.id === s.code) }))
    .filter((x): x is { s: SceneData['series'][number]; f: World['features'][number] } => !!x.f);
  const pad = Math.min(box.w, box.h) * (lit.length === 1 ? 0.22 : 0.12);
  const projection = geoEqualEarth();
  const target: World = lit.length ? { type: 'FeatureCollection', features: lit.map((x) => x.f) } : world;
  projection.fitExtent(
    [
      [box.x + pad, box.y + pad],
      [box.x + box.w - pad, box.y + box.h - pad],
    ],
    target,
  );
  // Nunca más lejos que el mundo entero (países dispersos) ni tan cerca que se pierda el contexto
  const worldFit = geoEqualEarth().fitExtent(
    [
      [box.x, box.y],
      [box.x + box.w, box.y + box.h],
    ],
    world,
  );
  if (projection.scale() < worldFit.scale()) projection.scale(worldFit.scale()).translate(worldFit.translate());
  const path = geoPath(projection);
  const cues = cueFrames(
    lit.map((x) => x.s.name),
    words,
    fps,
    durationInFrames,
    12,
    0.55,
  );
  const unit = unitSuffix(data.unit);
  const values = lit.map((x) => x.s.points.reduce((a, b) => (b.x > a.x ? b : a)));
  const max = Math.max(...values.map((v) => v.y));
  const year = Math.max(...values.map((v) => v.x), 0);
  // Cámara: acercamiento lento hacia el centro del encuadre
  const zoom = lerp(progress(frame, 0, durationInFrames, easeInOut), 1.06, 1);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // Rótulos sobre el centro de cada país, separados para que no se pisen (orden vertical, empuje hacia abajo)
  const w = 250 * u;
  const lh = 92 * u;
  const placed = lit.map(({ s, f }, i) => {
    const [px, py] = path.centroid(f);
    const x = cx + (px - cx) * zoom;
    const y = cy + (py - cy) * zoom;
    return { i, s, w, lx: Math.max(content.x, Math.min(content.x + content.w - w, x - w / 2)), ly: Math.max(box.y, y - lh / 2) };
  });
  const order = [...placed].sort((a, b) => a.ly - b.ly);
  for (let k = 1; k < order.length; k++)
    for (let j = 0; j < k; j++) {
      const a = order[j]!;
      const b = order[k]!;
      if (Math.abs(a.lx - b.lx) < w && b.ly < a.ly + lh) b.ly = a.ly + lh;
    }
  const overflow = Math.max(0, Math.max(...placed.map((x) => x.ly + lh)) - bottom);
  if (overflow) for (const x of placed) x.ly -= overflow;
  const aggregates = data.series.filter((s) => !world.features.some((f) => f.id === s.code));
  return (
    <>
      {head}
      <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, overflow: 'hidden', opacity: appear }}>
        <svg width={width} height={height} style={{ position: 'absolute', left: -box.x, top: -box.y }}>
          <g transform={`translate(${cx} ${cy}) scale(${zoom}) translate(${-cx} ${-cy})`}>
            {world.features.map((f) => (
              <path key={String(f.id)} d={path(f) ?? ''} fill={p.ink} fillOpacity={0.09} stroke={p.background} strokeWidth={1.2 * u} />
            ))}
            {lit.map(({ s, f }, i) => {
              const e = progress(frame, cues[i]!, cues[i]! + 12);
              // Intensidad por valor (el mayor, color pleno): una lectura de mapa coroplético sin leyenda inventada
              const k = max > 0 ? 0.45 + 0.55 * (values[i]!.y / max) : 1;
              return <path key={s.code} d={path(f) ?? ''} fill={p.primary} fillOpacity={e * k} stroke={p.ink} strokeOpacity={e * 0.5} strokeWidth={1.6 * u} />;
            })}
          </g>
        </svg>
      </div>
      {placed.map(({ s, lx, ly, w }, i) => {
        const e = progress(frame, cues[i]! + 4, cues[i]! + 16);
        return (
          <div key={s.code} style={{ position: 'absolute', left: lx, top: ly, width: w, textAlign: 'center', opacity: e, transform: `translateY(${(1 - e) * 12 * u}px)` }}>
            <div style={{ display: 'inline-block', padding: `${8 * u}px ${14 * u}px`, backgroundColor: p.background, borderRadius: 10 * u, boxShadow: `0 ${4 * u}px ${18 * u}px ${p.ink}22` }}>
              <div style={{ fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: 42 * u, lineHeight: 1, color: p.ink, fontVariantNumeric: 'tabular-nums' }}>
                {compact(values[i]!.y, lang)}
                <span style={{ fontSize: 24 * u }}>{unit}</span>
              </div>
              <div style={{ ...bodyType(style, 22 * u), marginTop: 4 * u, whiteSpace: 'nowrap' }}>{s.name}</div>
            </div>
          </div>
        );
      })}
      {aggregates.length > 0 && (
        <div style={{ position: 'absolute', left: content.x, top: bottom - 20 * u, ...bodyType(style, 26 * u), opacity: appear }}>
          {aggregates.map((s) => `${s.name}: ${compact(s.points.reduce((a, b) => (b.x > a.x ? b : a)).y, lang)}${unit}`).join(' · ')}
        </div>
      )}
      <div style={{ position: 'absolute', left: content.x, top: bottom + 24 * u, width: content.w, ...labelType(style, 20 * u), opacity: appear }}>
        {lang === 'es' ? 'Fuente' : 'Source'}: {data.source} · {year} · {data.license}
      </div>
    </>
  );
};
