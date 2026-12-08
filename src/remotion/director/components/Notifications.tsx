import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon, iconFor } from '../icons';
import { bodyType, Headline, headlineBand, highlightColor, labelType, lerp, progress, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

/**
 * Notificaciones que se acumulan: tarjetas de mensajes entrantes que empujan a las anteriores,
 * con una insignia de no leídos que no deja de subir. Para ganchos de «demanda desatendida».
 * items = vistas previas de los mensajes · label = nombre de la app (genérico) · value = no leídos al final.
 */
export const Notifications: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const areaTop = content.y + band.height + 30 * u;
  const areaH = content.y + content.h - areaTop;
  const cardH = 150 * u;
  const gap = 26 * u;
  const cardW = vertical ? content.w - 40 * u : Math.min(900 * u, content.w * 0.62);
  const left = vertical ? content.x : content.x + content.w - cardW;
  const enters = v.items.map((_, i) => useEnter(plan.frames[i]!));
  const appeared = enters.filter((e) => e > 0.5).length;
  const finalCount = v.value ?? v.items.length;
  // La insignia sube con cada tarjeta y, tras la última, corre hasta el total
  const tail = progress(frame, (plan.frames[v.items.length - 1] ?? 0) + 8, (plan.frames[v.items.length - 1] ?? 0) + Math.round(fps * 1.4));
  const count = Math.round(appeared < v.items.length ? appeared : lerp(tail, v.items.length, finalCount));
  const lastCue = plan.frames.filter((f) => frame >= f).pop() ?? -100;
  const bump = 1 + 0.25 * Math.max(0, 1 - (frame - lastCue) / 6);
  const shake = frame > (plan.frames[v.items.length - 1] ?? 0) + 10 ? Math.sin(frame * 1.7) * 3 * u * Math.max(0, 1 - (frame - (plan.frames[v.items.length - 1] ?? 0) - 10) / 20) : 0;
  const app = v.label ?? (lang === 'es' ? 'Mensajes' : 'Messages');
  const badge = 132 * u;
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <div style={{ position: 'absolute', left: 0, top: areaTop - 20 * u, width: '100%', height: areaH + 20 * u, overflow: 'hidden' }}>
        {v.items.map((msg, i) => {
          const e = enters[i]!;
          if (e <= 0) return null;
          // Posición: las más nuevas arriba; cada llegada empuja hacia abajo
          const slot = enters.slice(i + 1).reduce((a, x) => a + x, 0);
          const y = 20 * u + slot * (cardH + gap) - (1 - e) * (cardH + gap);
          const tilt = style.surface.kind === 'outline' ? ((i % 3) - 1) * 0.8 : 0;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: left + shake,
                top: y,
                width: cardW - 14 * u,
                height: cardH,
                display: 'flex',
                alignItems: 'center',
                gap: 26 * u,
                padding: `0 ${28 * u}px`,
                boxSizing: 'border-box',
                backgroundColor: p.surface,
                border: uiBorder(style, u, i === v.items.length - 1),
                borderRadius: uiRadius(style, u, 0.8),
                boxShadow: uiShadow(style, u, 0.8),
                opacity: Math.min(1, e * 1.4) * (y > areaH ? 0 : 1),
                transform: `rotate(${tilt}deg)`,
              }}
            >
              <div style={{ width: 84 * u, height: 84 * u, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: highlightColor(style), border: style.surface.kind === 'outline' ? `${4 * u}px solid ${p.ink}` : 'none', borderRadius: uiRadius(style, u, 0.5) }}>
                <Icon name={iconFor(`${app} mensaje`)} size={48 * u} color={p.ink} stroke={2.4} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', ...labelType(style, 24 * u), color: p.muted }}>
                  <span>{app}</span>
                  <span>{lang === 'es' ? 'ahora' : 'now'}</span>
                </div>
                <div style={{ ...bodyType(style, 38 * u), marginTop: 6 * u, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', lineHeight: 1.15 }}>{msg}</div>
              </div>
            </div>
          );
        })}
      </div>
      {count > 0 && (
        <div
          style={{
            position: 'absolute',
            left: vertical ? content.x + content.w - badge * 0.7 : left - badge * 0.5,
            top: areaTop - badge * 0.55,
            width: badge,
            height: badge,
            borderRadius: style.surface.kind === 'outline' ? 0 : '50%',
            backgroundColor: p.primary,
            color: p.onPrimary,
            border: style.surface.kind === 'outline' ? `${6 * u}px solid ${p.ink}` : 'none',
            boxShadow: uiShadow(style, u, 0.6),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: style.fonts.numeric,
            fontWeight: 700,
            fontSize: (String(count).length > 2 ? 50 : 64) * u,
            fontVariantNumeric: 'tabular-nums',
            transform: `scale(${bump}) rotate(${style.surface.kind === 'outline' ? -6 : 0}deg)`,
            zIndex: 2,
          }}
        >
          {count}
        </div>
      )}
    </>
  );
};
