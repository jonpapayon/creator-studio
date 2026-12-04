import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { invertStyle, type StyleSystem } from '../../../shared/director-styles';
import type { DirectorTimeline, Motif } from '../../../shared/storyboard';
import { contrastRatio } from '../../../shared/quality';
import { highlightColor, lerp, progress, type Layout } from '../kit';

/**
 * Motivo persistente del concepto: vive por encima de las escenas en la franja superior (fuera del área de
 * contenido y de los subtítulos) y cambia de estado en cada escena con un golpe corto. Contador, reloj,
 * etiqueta, línea de progreso o puntos. Sigue la paleta de la escena (también en las escenas en negativo).
 */
export function motifStateAt(motif: Motif, sceneIds: string[], index: number): string | null {
  for (let i = index; i >= 0; i--) {
    const v = motif.states[sceneIds[i]!];
    if (v !== undefined) return v;
  }
  return null;
}

export const MotifOverlay: React.FC<{ motif: Motif; timeline: DirectorTimeline; style: StyleSystem; layout: Layout }> = ({ motif, timeline, style: base, layout }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ids = timeline.scenes.map((s) => s.scene.id);
  let idx = timeline.scenes.findIndex((s, i) => frame >= s.startFrame && (i === timeline.scenes.length - 1 || frame < timeline.scenes[i + 1]!.startFrame));
  if (idx < 0) idx = 0;
  const ts = timeline.scenes[idx]!;
  if (motif.hideIn.includes(ts.scene.id)) return null;
  const state = motifStateAt(motif, ids, idx);
  if (state === null) return null;
  const prev = idx > 0 ? motifStateAt(motif, ids, idx - 1) : null;
  const changed = prev !== state;
  const style = ts.scene.inverted ? invertStyle(base) : base;
  const p = style.palette;
  const u = layout.u;
  const local = frame - ts.startFrame;
  const hit = changed ? progress(local, 0, 8) : 1;
  const firstIn = idx === 0 || prev === null ? progress(local, 4, 14) : 1;
  const outline = style.surface.kind === 'outline';
  const top = layout.vertical ? layout.content.y - 92 * u : 24 * u; // bajo la cabecera de las apps (≈0–150 px), sobre la línea superior
  const side: React.CSSProperties = motif.position === 'top-left' ? { left: layout.content.x } : { right: layout.content.x + (layout.vertical ? 60 * u : 0) };
  const box: React.CSSProperties = { position: 'absolute', top, ...side, opacity: firstIn, display: 'flex', alignItems: 'center', gap: 12 * u };
  const mono: React.CSSProperties = { fontFamily: style.fonts.label, fontWeight: 700, letterSpacing: 1 * u, fontVariantNumeric: 'tabular-nums' };
  const num = Number(state.replace(/[^\d.]/g, '')) || 0;

  let body: React.ReactNode;
  switch (motif.kind) {
    case 'clock': {
      // Reloj que corre: el estado fija la hora de la escena y los segundos avanzan
      const secs = Math.floor(local / fps) % 60;
      body = (
        <span style={{ ...mono, fontSize: 40 * u, color: p.ink, padding: `${4 * u}px ${12 * u}px`, border: outline ? `${4 * u}px solid ${p.ink}` : `${2 * u}px solid ${p.ink}40`, backgroundColor: p.surface }}>
          {state}
          <span style={{ color: p.primary }}>:{String(secs).padStart(2, '0')}</span>
        </span>
      );
      break;
    }
    case 'progress':
      body = (
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 * u }}>
          <span style={{ width: 220 * u, height: 16 * u, backgroundColor: `${p.ink}22`, position: 'relative', border: outline ? `${3 * u}px solid ${p.ink}` : 'none' }}>
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, num) * lerp(hit, 0.6, 1)}%`, backgroundColor: p.primary }} />
          </span>
          <span style={{ ...mono, fontSize: 26 * u, color: p.ink }}>{state}</span>
        </span>
      );
      break;
    case 'dots': {
      const n = Math.max(1, Math.min(12, Math.round(num) || 1));
      body = (
        <span style={{ display: 'flex', gap: 8 * u }}>
          {Array.from({ length: Math.max(n, 7) }, (_, k) => (
            <span key={k} style={{ width: 18 * u, height: 18 * u, borderRadius: style.radius ? '50%' : 0, backgroundColor: k < n ? (k === n - 1 ? p.primary : p.ink) : 'transparent', border: `${2 * u}px solid ${p.ink}`, transform: k === n - 1 ? `scale(${lerp(hit, 1.6, 1)})` : undefined }} />
          ))}
        </span>
      );
      break;
    }
    default:
      // counter / tag: bloque con golpe al cambiar (el texto nuevo cae desde arriba)
      body = (
        <span style={{ overflow: 'hidden', display: 'inline-block', padding: `${6 * u}px ${14 * u}px`, backgroundColor: motif.kind === 'counter' ? p.primary : highlightColor(style), color: motif.kind === 'counter' ? p.onPrimary : readableOn(highlightColor(style), p.ink, base.palette.ink), border: outline ? `${4 * u}px solid ${p.ink}` : 'none', boxShadow: outline ? `${6 * u}px ${6 * u}px 0 ${p.ink}` : 'none' }}>
          <span style={{ ...mono, fontSize: 36 * u, display: 'inline-block', transform: `translateY(${(1 - hit) * -110}%)` }}>{state}</span>
        </span>
      );
  }
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ ...box, transform: changed ? `scale(${lerp(hit, 1.12, 1)})` : undefined, transformOrigin: motif.position === 'top-left' ? 'left center' : 'right center' }}>{body}</div>
    </AbsoluteFill>
  );
};

/** Texto legible sobre el fondo de la etiqueta: en escenas en negativo la tinta clara pierde contraste sobre el resaltado. */
function readableOn(bg: string, ink: string, alt: string): string {
  try {
    return contrastRatio(ink, bg) >= contrastRatio(alt, bg) ? ink : alt;
  } catch {
    return ink;
  }
}
