import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { normWord } from '../../../shared/cues';
import type { Scene } from '../../../shared/storyboard';
import { Icon } from '../icons';
import { bodyType, Headline, headlineBand, highlightColor, labelType, lerp, progress, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

const DAYS = { es: ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE'], en: ['MON', 'TUE', 'WED', 'THU', 'FRI'] };
const DAY_KEYS = [
  ['lun', 'lunes', 'mon', 'monday'],
  ['mar', 'martes', 'tue', 'tuesday'],
  ['mie', 'miercoles', 'wed', 'wednesday'],
  ['jue', 'jueves', 'thu', 'thursday'],
  ['vie', 'viernes', 'fri', 'friday'],
];
const HOURS = [9, 11, 13, 15, 17];

/** Día y franja de una cita a partir de su texto («Mar 10:00 Corte»); si no los trae, reparto fijo. */
/**
 * Estado de la cita por prefijo: «✕ » o «x » = cancelada, «? » = no se presentó (hueco vacío); sin prefijo = confirmada.
 */
export type AppointmentStatus = 'ok' | 'cancelled' | 'noshow';

export function placeAppointment(text: string, i: number): { day: number; slot: number; time: string | null; label: string; status: AppointmentStatus } {
  const st: AppointmentStatus = /^(✕|x)\s/i.test(text) ? 'cancelled' : /^\?\s/.test(text) ? 'noshow' : 'ok';
  const words = text.replace(/^(✕|x|\?)\s+/i, '').split(/\s+/);
  let day = -1;
  let time: string | null = null;
  const rest: string[] = [];
  for (const w of words) {
    const n = normWord(w);
    const d = DAY_KEYS.findIndex((k) => k.includes(n));
    const m = /^(\d{1,2})(?::(\d{2}))?(h|am|pm)?$/i.exec(w);
    if (d >= 0 && day < 0) day = d;
    else if (m && !time) time = `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}`;
    else rest.push(w);
  }
  const hour = time ? Number(time.slice(0, 2)) : null;
  const slot = hour === null ? (i * 2 + 1) % HOURS.length : HOURS.reduce((best, h, k) => (Math.abs(h - hour) < Math.abs(HOURS[best]! - hour) ? k : best), 0);
  return { day: day >= 0 ? day : (i * 2 + 1) % 5, slot, time, label: rest.join(' ') || text, status: st };
}

/**
 * Calendario semanal: las citas caen solas en su hueco y, al final, sale un recordatorio.
 * items = citas («Mar 10:00 Corte») · label = texto del recordatorio (opcional).
 */
export const Calendar: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const outline = style.surface.kind === 'outline';
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const reminder = plan.extra.find((x) => x.key === 'reminder');
  const card = { x: content.x, y: content.y + band.height + 30 * u, w: content.w - (outline ? 12 * u : 0), h: 0 };
  // Si hay recordatorio, el calendario deja sitio debajo para la notificación
  card.h = Math.min(content.y + content.h - card.y - (reminder ? 190 * u : 10 * u), 760 * u);
  const head = 84 * u;
  const gutter = 70 * u;
  const colW = (card.w - gutter) / 5;
  const rowH = (card.h - head) / HOURS.length;
  const enter = useEnter(0);
  // Citas ocupadas en la misma celda se apilan desplazadas
  const placed = v.items.map((t, i) => placeAppointment(t, i));
  const rem = reminder ? progress(frame, reminder.frame, reminder.frame + 10) : 0;
  // «✕ texto» en el rótulo = recordatorio que NO se envió
  const notSent = /^(✕|x)\s/i.test(v.label ?? '');
  const reminderText = (v.label ?? '').replace(/^(✕|x)\s+/i, '');
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <div style={{ position: 'absolute', left: card.x, top: card.y + lerp(enter, 60 * u, 0), width: card.w, height: card.h, backgroundColor: p.surface, border: uiBorder(style, u, true), borderRadius: uiRadius(style, u), boxShadow: uiShadow(style, u), opacity: enter, overflow: 'hidden', boxSizing: 'border-box' }}>
        <div style={{ position: 'absolute', left: gutter, right: 0, top: 0, height: head, display: 'flex', borderBottom: outline ? `${5 * u}px solid ${p.ink}` : `${2 * u}px solid ${p.ink}1A` }}>
          {DAYS[lang].map((d, k) => (
            <div key={d} style={{ width: colW, display: 'flex', alignItems: 'center', justifyContent: 'center', ...labelType(style, 26 * u), color: p.ink, fontWeight: 700, borderLeft: k ? `${2 * u}px solid ${p.ink}14` : 'none' }}>
              {d}
            </div>
          ))}
        </div>
        {HOURS.map((h, r) => (
          <div key={h} style={{ position: 'absolute', left: 0, top: head + r * rowH, width: card.w, height: rowH, borderTop: r ? `${2 * u}px solid ${p.ink}14` : 'none' }}>
            <div style={{ position: 'absolute', left: 12 * u, top: 10 * u, ...labelType(style, 22 * u) }}>{`${h}:00`}</div>
          </div>
        ))}
        {DAYS[lang].map((_, k) => (
          <div key={k} style={{ position: 'absolute', left: gutter + k * colW, top: head, width: 2 * u, bottom: 0, backgroundColor: `${p.ink}14` }} />
        ))}
        {placed.map((a, i) => {
          const at = plan.frames[i]!;
          const e = useEnter(at);
          if (frame < at) return null;
          const x = gutter + a.day * colW + 6 * u;
          const y = head + a.slot * rowH + 6 * u;
          const drop = lerp(e, -rowH * 1.4, 0);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x,
                top: y + drop,
                width: colW - 12 * u,
                height: rowH - 12 * u,
                padding: 10 * u,
                boxSizing: 'border-box',
                backgroundColor: a.status === 'ok' ? (i % 2 === 0 ? p.primary : highlightColor(style)) : a.status === 'cancelled' ? p.surface : 'transparent',
                color: a.status === 'ok' ? (i % 2 === 0 ? p.onPrimary : p.ink) : p.muted,
                border: a.status === 'noshow' ? `${3 * u}px dashed ${p.ink}88` : outline ? `${4 * u}px solid ${p.ink}` : 'none',
                borderRadius: uiRadius(style, u, 0.3),
                boxShadow: outline ? `${6 * u}px ${6 * u}px 0 ${p.ink}` : 'none',
                opacity: Math.min(1, e * 1.5),
                overflow: 'hidden',
              }}
            >
              {a.time && <div style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 20 * u, opacity: 0.85 }}>{a.time}</div>}
              <div style={{ ...bodyType(style, 22 * u), color: 'inherit', lineHeight: 1.05, marginTop: 4 * u, textDecoration: a.status === 'cancelled' ? 'line-through' : undefined }}>{a.label}</div>
              {a.status !== 'ok' && (
                <div style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 18 * u, color: p.primary, marginTop: 4 * u, textTransform: 'uppercase' }}>{a.status === 'cancelled' ? (lang === 'es' ? 'Cancelada' : 'Cancelled') : lang === 'es' ? 'No llegó' : 'No-show'}</div>
              )}
            </div>
          );
        })}
      </div>
      {reminder && rem > 0 && (
        <div
          style={{
            position: 'absolute',
            left: content.x + (vertical ? 30 * u : content.w * 0.45),
            top: card.y + card.h + 40 * u + lerp(rem, 80 * u, 0),
            width: vertical ? content.w - 60 * u : content.w * 0.5,
            display: 'flex',
            alignItems: 'center',
            gap: 22 * u,
            padding: `${22 * u}px ${26 * u}px`,
            boxSizing: 'border-box',
            backgroundColor: p.ink,
            color: p.background,
            border: outline ? `${5 * u}px solid ${p.ink}` : 'none',
            borderRadius: uiRadius(style, u, 0.8),
            boxShadow: outline ? `${10 * u}px ${10 * u}px 0 ${p.primary}` : uiShadow(style, u),
            opacity: rem,
            zIndex: 3,
          }}
        >
          <div style={{ flex: 'none', width: 70 * u, height: 70 * u, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: p.primary, borderRadius: style.radius ? '50%' : 0 }}>
            <Icon name={notSent ? 'cross' : 'bell'} size={42 * u} color={p.onPrimary} stroke={2.4} />
          </div>
          <div>
            <div style={{ ...labelType(style, 22 * u), color: p.primary }}>{notSent ? (lang === 'es' ? 'Recordatorio no enviado' : 'Reminder not sent') : lang === 'es' ? 'Recordatorio enviado' : 'Reminder sent'}</div>
            <div style={{ ...bodyType(style, 32 * u), color: p.background, marginTop: 4 * u, textDecoration: notSent ? 'line-through' : undefined, opacity: notSent ? 0.7 : 1 }}>{reminderText}</div>
          </div>
        </div>
      )}
    </>
  );
};
