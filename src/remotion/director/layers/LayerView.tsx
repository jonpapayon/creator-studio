import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { StyledImage } from '../treatment';
import { layerEnterFrame } from '../../../shared/cues';
import type { Layer, Scene, TimedScene } from '../../../shared/storyboard';
import { Icon, iconFor, type IconName, isLucideIcon, LucideIcon, OWN_ICONS } from '../icons';
import { displayType, easeOut, highlightColor, labelType, lerp, progress, rand, uiBorder, uiRadius, uiShadow, useScene, type Box } from '../kit';
import { formatNumber } from '../components/Counter';

/**
 * Capas: piezas básicas animables (texto, forma, icono, contador, conector, insignia, tarjeta, partículas,
 * barra, imagen). Cada capa ocupa una caja en fracciones del área y entra cuando la voz dice su palabra
 * (`enter.word`) o en un instante (`enter.sec`). Leen los tokens del estilo: funcionan en todos los estilos.
 */
const SIZE = { s: 34, m: 48, l: 72, xl: 108 } as const;

export const LayerStack: React.FC<{ scene: Scene; area: Box; image?: TimedScene['image'] }> = ({ scene, area, image = null }) => {
  const { fps } = useVideoConfig();
  const { words, durationInFrames } = useScene();
  const enters = scene.layers.map((l, i) => layerEnterFrame(l, i, words, fps, durationInFrames));
  const boxOf = (l: Layer): Box => ({ x: area.x + l.x * area.w, y: area.y + l.y * area.h, w: l.w * area.w, h: l.h * area.h });
  return (
    <>
      {scene.layers.map((l, i) =>
        l.type === 'connector' ? (
          <Connector key={i} layer={l} at={enters[i]!} a={scene.layers[l.from ?? 0] ? boxOf(scene.layers[l.from ?? 0]!) : null} b={scene.layers[l.to ?? 0] ? boxOf(scene.layers[l.to ?? 0]!) : null} />
        ) : null,
      )}
      {scene.layers.map((l, i) => (l.type === 'connector' ? null : <LayerItem key={i} layer={l} index={i} at={enters[i]!} box={boxOf(l)} image={image} />))}
    </>
  );
};

function color(style: ReturnType<typeof useScene>['style'], tone: Layer['tone']): string {
  const p = style.palette;
  return tone === 'primary' ? p.primary : tone === 'accent' ? highlightColor(style) : tone === 'muted' ? p.muted : tone === 'surface' ? p.surface : p.ink;
}

const LayerItem: React.FC<{ layer: Layer; index: number; at: number; box: Box; image: TimedScene['image'] }> = ({ layer: l, index, at, box, image }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, baseUrl } = useScene();
  const u = layout.u;
  const p = style.palette;
  if (frame < at) return null;
  if (l.exitSec !== null && frame > l.exitSec * fps + 8) return null;
  const e = progress(frame, at, at + Math.round(fps * 0.35), easeOut);
  const out = l.exitSec !== null ? 1 - progress(frame, l.exitSec * fps, l.exitSec * fps + 8) : 1;
  const t = (frame - at) / fps;
  // Entrada
  let enterStyle: React.CSSProperties = {};
  switch (l.enter.anim) {
    case 'rise':
      enterStyle = { opacity: e, transform: `translateY(${lerp(e, 40 * u, 0)}px)` };
      break;
    case 'pop':
      enterStyle = { opacity: Math.min(1, e * 2), transform: `scale(${lerp(e, 0.4, 1) + Math.sin(Math.min(1, e) * Math.PI) * 0.08})` };
      break;
    case 'wipe':
    case 'mask':
      enterStyle = { clipPath: l.enter.anim === 'wipe' ? `inset(0 ${(1 - e) * 100}% 0 0)` : `inset(${(1 - e) * 100}% 0 0 0)` };
      break;
    case 'none':
      break;
    default:
      enterStyle = { opacity: e };
  }
  // Movimiento continuo
  let loop = '';
  if (l.loop === 'float') loop = `translateY(${Math.sin(t * 1.6 + index) * 8 * u}px)`;
  if (l.loop === 'pulse') loop = `scale(${1 + 0.04 * Math.sin(t * 4 + index)})`;
  if (l.loop === 'spin') loop = `rotate(${t * 40}deg)`;
  if (l.loop === 'drift') loop = `translateX(${Math.sin(t * 0.7 + index) * 14 * u}px)`;
  const wrap: React.CSSProperties = { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, opacity: out * ((enterStyle.opacity as number | undefined) ?? 1), transform: [enterStyle.transform, loop].filter(Boolean).join(' ') || undefined, clipPath: enterStyle.clipPath };
  const c = color(style, l.tone);
  const outline = style.surface.kind === 'outline';
  const draw = l.enter.anim === 'draw' ? e : 1;

  switch (l.type) {
    case 'text': {
      // Corrección por anchura de la fuente del estilo; la palabra más larga siempre cabe en la caja
      const em = 0.66 / layout.fw;
      const longest = Math.max(1, ...l.text.split(/\s+/).map((w) => w.length));
      let size = Math.min(SIZE[l.size] * u * layout.fw, (box.w * 0.98) / (longest * em));
      // Y que todas las líneas quepan en la altura de la caja (reduce el cuerpo si hace falta)
      const linesAt = (px: number) => Math.ceil((l.text.length * em * px) / (box.w * 0.98));
      while (size > 14 * u && linesAt(size) * size * Math.max(1, style.type.lineHeight) > box.h * 1.02) size *= 0.92;
      const shown = l.enter.anim === 'type' ? l.text.slice(0, Math.ceil(l.text.length * progress(frame, at, at + Math.max(6, l.text.length * 1.2), (x) => x))) : l.text;
      return (
        <div style={{ ...wrap, ...displayType(style, size), color: c, lineHeight: Math.max(1, style.type.lineHeight), display: 'flex', alignItems: 'center' }}>
          <span>{shown}</span>
        </div>
      );
    }
    case 'shape': {
      const kind = l.detail || 'rect';
      const sw = (outline ? 6 : 3) * u;
      const W = box.w;
      const H = box.h;
      return (
        <svg style={{ ...wrap, overflow: 'visible' }} width={W} height={H}>
          {kind === 'circle' && <circle cx={W / 2} cy={H / 2} r={Math.min(W, H) / 2} fill={c} />}
          {kind === 'ring' && <circle cx={W / 2} cy={H / 2} r={Math.min(W, H) / 2 - sw} fill="none" stroke={c} strokeWidth={sw * 1.5} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />}
          {kind === 'line' && <line x1={0} y1={H / 2} x2={W * draw} y2={H / 2} stroke={c} strokeWidth={sw} />}
          {kind === 'arrow' && (
            <g stroke={c} strokeWidth={sw} fill="none">
              <line x1={0} y1={H / 2} x2={W * draw} y2={H / 2} />
              {draw > 0.95 && <polyline points={`${W - 24 * u},${H / 2 - 18 * u} ${W},${H / 2} ${W - 24 * u},${H / 2 + 18 * u}`} />}
            </g>
          )}
          {(kind === 'rect' || !['circle', 'ring', 'line', 'arrow'].includes(kind)) && <rect x={0} y={0} width={W} height={H} fill={c} stroke={outline ? p.ink : 'none'} strokeWidth={outline ? sw : 0} />}
        </svg>
      );
    }
    case 'icon': {
      // Iconos propios primero (los proyectos existentes no cambian); después Lucide por nombre; si no, por palabra clave
      const own = /^[a-z]+$/.test(l.text) && OWN_ICONS.has(l.text);
      const lucide = !own && isLucideIcon(l.text.trim());
      const name = (own ? l.text : iconFor(l.text)) as IconName;
      return (
        <div style={{ ...wrap, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {lucide ? <LucideIcon name={l.text.trim()} size={Math.min(box.w, box.h)} color={c} stroke={style.fonts.displayWeight <= 400 ? 1.5 : 2.2} draw={draw} /> : <Icon name={name} size={Math.min(box.w, box.h)} color={c} stroke={2.2} draw={draw} />}
        </div>
      );
    }
    case 'counter': {
      const v = l.value ?? 0;
      const k = progress(frame, at, at + Math.round(fps * 1.1), easeOut);
      const decimals = Math.min(1, (String(v).split('.')[1] ?? '').length);
      return (
        <div style={{ ...wrap, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: Math.min(box.h * 0.7, (box.w / Math.max(3, String(Math.round(v)).length + l.detail.length)) * 1.5), lineHeight: 0.9, color: l.tone === 'ink' ? p.primary : c, fontVariantNumeric: 'tabular-nums' }}>
            {formatNumber(v * k, decimals)}
            {l.detail}
          </div>
          {l.text && <div style={{ ...labelType(style, 24 * u), color: p.ink, marginTop: 6 * u }}>{l.text}</div>}
        </div>
      );
    }
    case 'badge':
      return (
        <div style={{ ...wrap, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: c, color: l.tone === 'ink' ? p.background : p.ink, fontFamily: style.fonts.label, fontWeight: 700, fontSize: Math.min(30 * u, box.h * 0.45), textTransform: 'uppercase', border: outline ? `${4 * u}px solid ${p.ink}` : 'none', borderRadius: style.radius ? box.h / 2 : 0, boxSizing: 'border-box', padding: `0 ${12 * u}px`, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          {l.text}
        </div>
      );
    case 'card':
      return (
        <div style={{ ...wrap, padding: 20 * u, boxSizing: 'border-box', backgroundColor: p.surface, border: uiBorder(style, u, true), borderRadius: uiRadius(style, u), boxShadow: uiShadow(style, u, 0.7), display: 'flex', flexDirection: 'column', gap: 10 * u, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u }}>
            <span style={{ width: 16 * u, height: 16 * u, backgroundColor: c === p.surface ? p.primary : c, flex: 'none' }} />
            <span style={{ fontFamily: style.fonts.display, fontWeight: style.fonts.displayWeight, fontSize: 30 * u, color: p.ink, textTransform: style.type.transform, lineHeight: 1 }}>{l.text}</span>
          </div>
          {l.detail && <div style={{ fontFamily: style.fonts.text, fontSize: 24 * u, color: p.muted, lineHeight: 1.2 }}>{l.detail}</div>}
        </div>
      );
    case 'bar': {
      const v = Math.max(0, Math.min(100, l.value ?? 60));
      const k = progress(frame, at, at + Math.round(fps * 0.9), easeOut);
      return (
        <div style={{ ...wrap, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 * u }}>
          {l.text && <div style={{ ...labelType(style, 22 * u), color: p.ink }}>{l.text}</div>}
          <div style={{ height: Math.max(10 * u, box.h * 0.45), backgroundColor: `${p.ink}18`, position: 'relative' }}>
            <div style={{ position: 'absolute', inset: 0, width: `${v * k}%`, backgroundColor: c === p.ink ? p.primary : c, border: outline ? `${3 * u}px solid ${p.ink}` : 'none', boxSizing: 'border-box' }} />
          </div>
        </div>
      );
    }
    case 'particles': {
      const n = Math.round(8 + ((l.value ?? 40) / 100) * 40);
      return (
        <svg style={wrap} width={box.w} height={box.h}>
          {Array.from({ length: n }, (_, k) => {
            const born = at + Math.round(rand(k * 3.7 + index) * fps * 1.2);
            if (frame < born) return null;
            const x = rand(k * 1.7 + index) * box.w + Math.sin(t + k) * 6 * u;
            const y = rand(k * 5.3 + index) * box.h + Math.cos(t * 0.8 + k) * 6 * u;
            const r = (rand(k * 9.1) > 0.85 ? 8 : 4) * u;
            return rand(k * 9.1) > 0.85 ? <rect key={k} x={x - r} y={y - r} width={r * 2} height={r * 2} fill={p.primary} /> : <circle key={k} cx={x} cy={y} r={r} fill={c} fillOpacity={0.6} />;
          })}
        </svg>
      );
    }
    case 'image':
      // La foto de la escena (assetQuery, resuelta por el Asset Manager); sin foto pertinente, bloque rayado
      return (
        <div style={{ ...wrap, overflow: 'hidden', border: outline ? `${5 * u}px solid ${p.ink}` : 'none', background: `repeating-linear-gradient(45deg, ${p.ink} 0 ${14 * u}px, ${p.primary} ${14 * u}px ${28 * u}px)` }}>
          {image && <StyledImage src={`${baseUrl}${image.file}`} video={image.video} />}
        </div>
      );
    default:
      return null;
  }
};

const Connector: React.FC<{ layer: Layer; at: number; a: Box | null; b: Box | null }> = ({ layer, at, a, b }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const { style, layout } = useScene();
  if (!a || !b || frame < at) return null;
  const u = layout.u;
  const p = style.palette;
  const d = progress(frame, at, at + Math.round(fps * 0.4));
  // Los conectores salen del borde de cada caja (no del centro), para no cruzar el contenido
  const [ax, ay] = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2, 10 * u);
  const [bx, by] = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2, 10 * u);
  const k = ((frame - at) / (fps * 0.9)) % 1;
  const outline = style.surface.kind === 'outline';
  return (
    <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
      <line x1={ax} y1={ay} x2={lerp(d, ax, bx)} y2={lerp(d, ay, by)} stroke={color(style, layer.tone)} strokeWidth={(outline ? 5 : 3) * u} strokeDasharray={style.surface.kind === 'hud' ? `${10 * u} ${8 * u}` : undefined} />
      {d >= 1 && <rect x={lerp(k, ax, bx) - 8 * u} y={lerp(k, ay, by) - 8 * u} width={16 * u} height={16 * u} fill={p.primary} />}
    </svg>
  );
};

/** Punto del borde de la caja (con margen) en la dirección hacia (tx, ty). */
export function edgePoint(box: Box, tx: number, ty: number, pad = 0): [number, number] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const t = Math.min(dx ? (box.w / 2 + pad) / Math.abs(dx) : Infinity, dy ? (box.h / 2 + pad) / Math.abs(dy) : Infinity);
  return [cx + dx * Math.min(1, t), cy + dy * Math.min(1, t)];
}
