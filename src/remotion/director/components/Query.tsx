import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon } from '../icons';
import { bodyType, easeOut, Headline, headlineBand, highlightColor, labelType, lerp, progress, rand, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

/**
 * Interfaz ficticia de consulta al negocio: la pregunta se escribe en el campo, el sistema «piensa» y
 * responde con una visualización distinta según el modo (visual.label):
 *   intro · bars (ranking) · list (clientes inactivos) · heatmap (semana) · segments (tipos de cliente).
 * items[0] = pregunta (o texto del campo en intro); items[1..] = filas/etiquetas de la respuesta.
 * Todas las cifras son ILUSTRATIVAS y la interfaz lo indica siempre.
 */
export const Query: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames, index } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const mode = (scene.visual.label ?? 'bars') as 'intro' | 'bars' | 'list' | 'heatmap' | 'segments';
  const q = scene.visual.items[0] ?? '';
  const rows = scene.visual.items.slice(1);
  const typedAt = plan.extra.find((x) => x.key === 'typed')!.frame;
  const answerAt = plan.extra.find((x) => x.key === 'answer')!.frame;
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const win = { x: content.x, y: content.y + band.height + 20 * u, w: content.w - (outline ? 12 * u : 0), h: 0 };
  win.h = content.y + content.h - win.y - 10 * u;
  const enter = useEnter(0);
  const typed = mode === 'intro' ? Math.floor(progress(frame, 6, 6 + q.length * 1.2, (x) => x) * q.length) : Math.floor(progress(frame, 6, typedAt, (x) => x) * q.length);
  const thinking = frame >= typedAt && frame < answerAt;
  const cursor = Math.floor(frame / 8) % 2 === 0;
  const header = 76 * u;
  const field = { x: 26 * u, y: header + 24 * u, w: win.w - 52 * u, h: q.length > 30 ? 128 * u : 96 * u };
  const vizTop = field.y + field.h + 34 * u;
  const viz = { x: 26 * u, y: vizTop, w: win.w - 52 * u, h: win.h - vizTop - 70 * u };
  const show = progress(frame, answerAt, answerAt + 10, easeOut);
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={scene.visual.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <div style={{ position: 'absolute', left: win.x, top: win.y + lerp(enter, 50 * u, 0), width: win.w, height: win.h, backgroundColor: p.surface, border: uiBorder(style, u, true), borderRadius: uiRadius(style, u), boxShadow: uiShadow(style, u), opacity: enter, overflow: 'hidden' }}>
        {/* Barra de la app */}
        <div style={{ height: header, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${24 * u}px`, backgroundColor: p.ink, color: p.background }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 12 * u, fontFamily: style.fonts.label, fontWeight: 700, fontSize: 24 * u, letterSpacing: 1 * u }}>
            <span style={{ width: 18 * u, height: 18 * u, backgroundColor: p.primary, display: 'inline-block' }} />
            MEMORIA OPERATIVA
          </span>
          <span style={{ fontFamily: style.fonts.label, fontSize: 20 * u, color: highlightColor(style) }}>● {lang === 'es' ? 'EN LÍNEA' : 'ONLINE'}</span>
        </div>
        {/* Campo de consulta */}
        <div style={{ position: 'absolute', left: field.x, top: field.y, width: field.w, height: field.h, display: 'flex', alignItems: 'center', gap: 16 * u, padding: `0 ${22 * u}px`, boxSizing: 'border-box', border: `${outline ? 5 : 2}px solid ${p.ink}`, backgroundColor: p.background }}>
          <Icon name="chat" size={36 * u} color={p.ink} stroke={2.4} />
          <span style={{ ...bodyType(style, q.length > 30 ? 30 * u : 32 * u), textTransform: 'none', flex: 1, lineHeight: 1.15 }}>
            {mode === 'intro' && typed === 0 ? <span style={{ color: p.muted }}>{lang === 'es' ? 'Pregúntale a tu negocio…' : 'Ask your business…'}</span> : q.slice(0, typed)}
            {(frame < typedAt || mode === 'intro') && cursor && <span style={{ display: 'inline-block', width: 3 * u, height: 34 * u, backgroundColor: p.primary, marginLeft: 3 * u, verticalAlign: 'middle' }} />}
          </span>
          <span style={{ width: 56 * u, height: 56 * u, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: p.primary }}>
            <Icon name="send" size={30 * u} color={p.onPrimary} stroke={2.4} />
          </span>
        </div>
        {/* Respuesta */}
        <div style={{ position: 'absolute', left: viz.x, top: viz.y, width: viz.w, height: viz.h }}>
          {thinking && <Thinking />}
          {mode === 'intro' && <Chips items={rows} at={answerAt} />}
          {mode !== 'intro' && show > 0 && (
            <div style={{ opacity: show, transform: `translateY(${lerp(show, 24 * u, 0)}px)`, height: '100%' }}>
              {mode === 'bars' && <Bars rows={rows} at={answerAt} h={viz.h} seed={index} />}
              {mode === 'list' && <List rows={rows} at={answerAt} seed={index} />}
              {mode === 'heatmap' && <Heatmap at={answerAt} w={viz.w} h={viz.h} lang={lang} />}
              {mode === 'segments' && <Segments rows={rows} at={answerAt} w={viz.w} h={viz.h} />}
            </div>
          )}
        </div>
        {mode !== 'intro' && (
          <div style={{ position: 'absolute', left: 26 * u, bottom: 22 * u, ...labelType(style, 20 * u), color: p.muted, opacity: show }}>
            ▲ {lang === 'es' ? 'DATOS ILUSTRATIVOS · NO SON CIFRAS REALES' : 'ILLUSTRATIVE DATA · NOT REAL FIGURES'}
          </div>
        )}
      </div>
    </>
  );
};

const Thinking: React.FC = () => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  return (
    <div style={{ display: 'flex', gap: 10 * layout.u, padding: 10 * layout.u }}>
      {[0, 1, 2].map((k) => (
        <div key={k} style={{ width: 16 * layout.u, height: 16 * layout.u, backgroundColor: style.palette.primary, opacity: 0.3 + 0.7 * Math.max(0, Math.sin((frame - k * 3) / 3)) }} />
      ))}
    </div>
  );
};

const Chips: React.FC<{ items: string[]; at: number }> = ({ items, at }) => {
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 * u }}>
      {items.map((t, i) => {
        const e = useEnter(at + i * 6);
        return (
          <div key={i} style={{ alignSelf: 'flex-start', padding: `${14 * u}px ${20 * u}px`, border: `${style.surface.kind === 'outline' ? 4 : 2}px solid ${p.ink}`, backgroundColor: i === 0 ? highlightColor(style) : p.surface, ...bodyType(style, 28 * u), textTransform: 'none', opacity: e, transform: `translateX(${lerp(e, 40 * u, 0)}px)` }}>
            {t}
          </div>
        );
      })}
    </div>
  );
};

/** Valores ilustrativos deterministas y decrecientes (con un ganador claro). */
const illustrative = (n: number, seed: number) => Array.from({ length: n }, (_, i) => Math.round(100 - i * (18 + rand(seed * 7 + i) * 10)));

const Bars: React.FC<{ rows: string[]; at: number; h: number; seed: number }> = ({ rows, at, h, seed }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  const vals = illustrative(rows.length, seed);
  const rowH = Math.min(120 * u, h / Math.max(1, rows.length));
  return (
    <div>
      {rows.map((r, i) => {
        const g = progress(frame, at + i * 4, at + i * 4 + 16, easeOut);
        return (
          <div key={i} style={{ height: rowH, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', ...bodyType(style, 28 * u), marginBottom: 8 * u }}>
              <span>{i === 0 ? '★ ' : ''}{r}</span>
              <span style={{ fontFamily: style.fonts.label, color: i === 0 ? p.primary : p.muted }}>{Math.round(vals[i]! * g)}</span>
            </div>
            <div style={{ height: 30 * u, width: `${vals[i]! * g}%`, backgroundColor: i === 0 ? p.primary : p.ink, opacity: i === 0 ? 1 : 0.75, border: style.surface.kind === 'outline' ? `${3 * u}px solid ${p.ink}` : 'none', boxSizing: 'border-box' }} />
          </div>
        );
      })}
    </div>
  );
};

const List: React.FC<{ rows: string[]; at: number; seed: number }> = ({ rows, at, seed }) => {
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 * u }}>
      {rows.map((r, i) => {
        const e = useEnter(at + i * 5);
        const days = 91 + Math.round(rand(seed * 5 + i) * 60);
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16 * u, padding: `${14 * u}px ${16 * u}px`, borderBottom: `${2 * u}px solid ${p.ink}22`, opacity: e, transform: `translateX(${lerp(e, 30 * u, 0)}px)` }}>
            <div style={{ width: 54 * u, height: 54 * u, backgroundColor: highlightColor(style), border: `${3 * u}px solid ${p.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: style.fonts.display, fontWeight: 700, fontSize: 22 * u }}>
              {r.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()}
            </div>
            <span style={{ ...bodyType(style, 30 * u), textTransform: 'none', flex: 1 }}>{r}</span>
            <span style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 24 * u, color: p.onPrimary, backgroundColor: p.primary, padding: `${4 * u}px ${10 * u}px` }}>{days} DÍAS</span>
          </div>
        );
      })}
    </div>
  );
};

const Heatmap: React.FC<{ at: number; w: number; h: number; lang: 'es' | 'en' }> = ({ at, w, h, lang }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  const days = lang === 'es' ? ['L', 'M', 'X', 'J', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const weeks = 4;
  const hot = 4; // día ilustrativo con más cancelaciones
  const cell = Math.min((w - 60 * u) / 7, (h - 120 * u) / weeks) - 8 * u;
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(7, ${cell}px)`, gap: 8 * u, marginLeft: 0 }}>
        {days.map((d, i) => (
          <div key={i} style={{ textAlign: 'center', ...labelType(style, 22 * u), color: i === hot ? p.primary : p.ink, fontWeight: 700 }}>{d}</div>
        ))}
        {Array.from({ length: weeks * 7 }, (_, k) => {
          const day = k % 7;
          const v = day === hot ? 0.75 + rand(k) * 0.25 : rand(k * 3.7) * 0.45;
          const e = progress(frame, at + k * 0.8, at + k * 0.8 + 8);
          return <div key={k} style={{ height: cell, backgroundColor: day === hot ? p.primary : p.ink, opacity: e * (0.12 + v * 0.88), border: day === hot && style.surface.kind === 'outline' ? `${3 * u}px solid ${p.ink}` : 'none' }} />;
        })}
      </div>
      <div style={{ marginTop: 22 * u, ...bodyType(style, 30 * u), opacity: progress(frame, at + 20, at + 30) }}>
        <span style={{ backgroundColor: highlightColor(style), padding: `0 ${8 * u}px` }}>{lang === 'es' ? 'Patrón: viernes' : 'Pattern: Friday'}</span>
      </div>
    </div>
  );
};

const Segments: React.FC<{ rows: string[]; at: number; w: number; h: number }> = ({ rows, at, w, h }) => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  const vals = [52, 31, 17].slice(0, rows.length);
  const size = Math.min(w * 0.55, h - 20 * u);
  const r = size / 2 - 20 * u;
  const C = 2 * Math.PI * r;
  const draw = progress(frame, at, at + 24, easeOut);
  let acc = 0;
  const colors = [p.primary, highlightColor(style), p.ink];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 30 * u }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)', flex: 'none' }}>
        {vals.map((v, i) => {
          const len = (v / 100) * C * draw;
          const off = (acc / 100) * C * draw;
          acc += v;
          return <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colors[i % 3]} strokeWidth={46 * u} strokeDasharray={`${len} ${C}`} strokeDashoffset={-off} />;
        })}
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 * u }}>
        {rows.map((t, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 * u, opacity: progress(frame, at + 8 + i * 5, at + 16 + i * 5) }}>
            <span style={{ width: 26 * u, height: 26 * u, backgroundColor: colors[i % 3], border: `${2 * u}px solid ${p.ink}`, flex: 'none' }} />
            <span style={{ ...bodyType(style, 28 * u), textTransform: 'none' }}>
              {t} <b style={{ fontFamily: style.fonts.label }}>{vals[i]}%</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
