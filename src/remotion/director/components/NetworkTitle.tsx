import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { displayType, emphasisStyle, headlineSize, highlightColor, labelType, lerp, progress, rand, sceneCues, useScene } from '../kit';

/**
 * Titular con red de datos: cada palabra entra de golpe a gran tamaño en el centro y se asienta en su
 * lugar del titular; detrás, una red de puntos de datos se va formando (nodos que aparecen y se enlazan
 * con sus vecinos) y late. Para ganchos que deben detener el scroll.
 */
export const NetworkTitle: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const { style, layout, words: spoken, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const plan = sceneCues(scene, spoken, fps, durationInFrames);
  const words = scene.onScreenText.split(/\s+/).filter(Boolean);
  const emph = new Set((scene.visual.emphasis ?? '').toLowerCase().split(/\s+/).filter(Boolean));
  const size = headlineSize(scene.onScreenText, u, vertical ? 150 : 128, 84, layout.hs);
  // Red: nodos deterministas en todo el cuadro (más densos fuera del bloque del titular)
  const N = 34;
  const nodes = Array.from({ length: N }, (_, k) => ({
    x: (0.04 + 0.92 * rand(k * 3.1 + 1)) * width,
    y: (0.08 + 0.84 * rand(k * 7.7 + 2)) * height,
    born: Math.round(rand(k * 1.3) * durationInFrames * 0.55),
    hot: rand(k * 5.9) > 0.8,
  }));
  const edges: Array<[number, number]> = [];
  nodes.forEach((a, i) => {
    const near = nodes
      .map((b, j) => ({ j, d: Math.hypot(a.x - b.x, a.y - b.y) }))
      .filter((x) => x.j !== i)
      .sort((m, n) => m.d - n.d)
      .slice(0, 2);
    for (const { j } of near) if (i < j) edges.push([i, j]);
  });
  const t = frame / fps;
  const last = plan.frames[plan.frames.length - 1] ?? 0;
  const settled = progress(frame, last + 6, last + 18);
  return (
    <>
      <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
        {edges.map(([i, j], k) => {
          const a = nodes[i]!;
          const b = nodes[j]!;
          const e = progress(frame, Math.max(a.born, b.born) + 4, Math.max(a.born, b.born) + 16);
          if (e <= 0) return null;
          return <line key={k} x1={a.x} y1={a.y} x2={lerp(e, a.x, b.x)} y2={lerp(e, a.y, b.y)} stroke={p.ink} strokeOpacity={0.18} strokeWidth={2 * u} />;
        })}
        {nodes.map((n, k) => {
          const e = progress(frame, n.born, n.born + 8);
          if (e <= 0) return null;
          const pulse = n.hot ? 1 + 0.35 * Math.max(0, Math.sin(t * 4 + k)) : 1;
          const r = (n.hot ? 9 : 5) * u * e * pulse;
          return n.hot ? <rect key={k} x={n.x - r} y={n.y - r} width={r * 2} height={r * 2} fill={p.primary} /> : <circle key={k} cx={n.x} cy={n.y} r={r} fill={p.ink} fillOpacity={0.55} />;
        })}
      </svg>
      <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: content.h, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ ...displayType(style, size), lineHeight: 0.92 }}>
          {words.map((w, i) => {
            const at = plan.frames[i]!;
            if (frame < at) return <span key={i} style={{ display: 'inline-block', marginRight: '0.22em', opacity: 0 }}>{w}</span>;
            // Golpe: entra muy grande y cae a su sitio en 5 frames, con un leve rebote seco
            const hit = progress(frame, at, at + 5, (x) => 1 - Math.pow(1 - x, 3));
            const scale = lerp(hit, 1.9, 1);
            const isE = emph.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
            // Mientras entran, las palabras ya colocadas se atenúan para dar ritmo; al final todo queda firme
            const newest = plan.frames.filter((f) => frame >= f).length - 1;
            const dim = i < newest && settled < 1 ? lerp(settled, 0.35, 1) : 1;
            return (
              <span key={i} style={{ display: 'inline-block', marginRight: '0.22em', transform: `scale(${scale})`, transformOrigin: '30% 60%', opacity: dim, ...(isE ? emphasisStyle(style, u) : {}) }}>
                {w}
              </span>
            );
          })}
        </div>
        <div style={{ marginTop: 40 * u, display: 'flex', gap: 18 * u, alignItems: 'center', opacity: settled }}>
          <span style={{ width: 70 * u * settled, height: 10 * u, backgroundColor: highlightColor(style) }} />
          <span style={{ ...labelType(style, 26 * u), color: p.ink }}>{scene.visual.label ?? `${nodes.filter((n) => frame >= n.born).length.toString().padStart(3, '0')} DATOS / HOY`}</span>
        </div>
      </div>
    </>
  );
};
