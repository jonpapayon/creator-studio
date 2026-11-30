import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Visual } from '../../../shared/storyboard';
import { bodyType, cueFrames, displayType, Emphasis, lerp, progress, useEnter, useScene } from '../kit';

/**
 * Process diagram: 2-4 pasos conectados. Cada paso aparece cuando la narración lo nombra
 * y el conector hacia él se dibuja justo antes. Vertical en 9:16, horizontal en 1:1 y 16:9.
 * Nodos y conectores siguen el estilo: círculos con trazo punteado (Explainer), cuadrados con sombra dura
 * y trazo macizo (Brutalist), módulos HUD con trazo discontinuo (Digital), círculos finos con filete (Documentary).
 */
export const ProcessDiagram: React.FC<{ text: string; visual: Visual }> = ({ text, visual }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const kind = style.surface.kind;
  const items = visual.items;
  const cues = cueFrames(items, words, fps, durationInFrames, 10);
  const head = useEnter(0);
  const headH = 190 * u;
  const area = { x: content.x, y: content.y + headH, w: content.w, h: content.h - headH };
  const n = items.length;
  const node = 92 * u;
  const pos = items.map((_, i) =>
    vertical
      ? { x: area.x + node / 2 + 8 * u, y: area.y + (area.h * (i + 0.5)) / n }
      : { x: area.x + (area.w * (i + 0.5)) / n, y: area.y + area.h * 0.42 },
  );
  const active = cues.filter((c) => frame >= c).length - 1;
  const line: React.SVGProps<SVGLineElement> =
    kind === 'outline'
      ? { stroke: p.ink, strokeWidth: 6 * u, strokeLinecap: 'butt' }
      : kind === 'hud'
        ? { stroke: p.primary, strokeOpacity: 0.6, strokeWidth: 2 * u, strokeDasharray: `${10 * u} ${8 * u}` }
        : kind === 'rule'
          ? { stroke: p.ink, strokeOpacity: 0.35, strokeWidth: 2 * u }
          : { stroke: p.ink, strokeOpacity: 0.18, strokeWidth: 8 * u, strokeLinecap: 'round', strokeDasharray: `${2 * u} ${18 * u}` };
  return (
    <>
      <div style={{ position: 'absolute', left: content.x, top: content.y, width: content.w, height: headH, display: 'flex', alignItems: 'center', ...displayType(style, 70 * u), lineHeight: Math.max(1, style.type.lineHeight), opacity: head, transform: `translateY(${lerp(head, 30 * u, 0)}px)` }}>
        <span>
          <Emphasis text={text} emphasis={visual.emphasis} />
        </span>
      </div>
      <svg width={layout.content.x * 2 + content.w} height={content.y + content.h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {pos.slice(1).map((b, i) => {
          const a = pos[i]!;
          const d = progress(frame, cues[i + 1]! - 10, cues[i + 1]!);
          return <line key={i} x1={a.x} y1={a.y} x2={lerp(d, a.x, b.x)} y2={lerp(d, a.y, b.y)} {...line} />;
        })}
      </svg>
      {items.map((label, i) => (
        <Step key={i} label={label} index={i} at={cues[i]!} x={pos[i]!.x} y={pos[i]!.y} size={node} vertical={vertical} active={i === active} labelWidth={vertical ? area.w - node - 60 * u : area.w / n - 30 * u} />
      ))}
    </>
  );
};

const Step: React.FC<{ label: string; index: number; at: number; x: number; y: number; size: number; vertical: boolean; active: boolean; labelWidth: number }> = ({ label, index, at, x, y, size, vertical, active, labelWidth }) => {
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  const kind = style.surface.kind;
  const e = useEnter(at);
  const scale = lerp(e, kind === 'rule' ? 0.85 : 0.4, 1);
  let nodeStyle: React.CSSProperties;
  let num = String(index + 1);
  switch (kind) {
    case 'outline':
      nodeStyle = { borderRadius: 0, backgroundColor: active ? p.primary : p.surface, border: `${6 * u}px solid ${p.ink}`, color: p.ink, boxShadow: `${8 * u}px ${8 * u}px 0 ${p.ink}`, fontFamily: style.fonts.display, fontWeight: 700 };
      break;
    case 'hud':
      num = String(index + 1).padStart(2, '0');
      nodeStyle = { borderRadius: 8 * u, backgroundColor: active ? `${p.primary}26` : p.surface, border: `${2 * u}px solid ${active ? p.primary : `${p.primary}66`}`, color: p.primary, boxShadow: active ? `0 0 ${26 * u}px ${p.primary}66` : 'none', fontFamily: style.fonts.label, fontWeight: 700, fontSize: 36 * u };
      break;
    case 'rule':
      nodeStyle = { borderRadius: '50%', backgroundColor: active ? p.primary : p.background, border: `${2 * u}px solid ${p.primary}`, color: active ? p.onPrimary : p.primary, fontFamily: style.fonts.display, fontWeight: 400, fontStyle: 'italic' };
      break;
    default:
      nodeStyle = { borderRadius: '50%', backgroundColor: active ? p.primary : p.surface, border: `${5 * u}px solid ${p.primary}`, color: active ? p.onPrimary : p.primary, boxShadow: active ? `0 ${14 * u}px ${34 * u}px ${p.primary}55` : 'none', fontFamily: style.fonts.display, fontWeight: 800 };
  }
  return (
    <div style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, opacity: e, display: 'flex', flexDirection: vertical ? 'row' : 'column', alignItems: 'center', gap: 30 * u, width: vertical ? undefined : size }}>
      <div style={{ flex: 'none', width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 44 * u, transform: `scale(${scale})`, ...nodeStyle }}>{num}</div>
      <div style={{ width: labelWidth, ...bodyType(style, 50 * u), textAlign: vertical ? 'left' : 'center', transform: `translate${vertical ? 'X' : 'Y'}(${lerp(e, 24 * u, 0)}px)`, marginLeft: vertical ? 0 : (size - labelWidth) / 2 }}>{label}</div>
    </div>
  );
};
