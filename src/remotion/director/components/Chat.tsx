import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Icon } from '../icons';
import { bodyType, Headline, headlineBand, highlightColor, labelType, lerp, progress, sceneCues, uiBorder, uiRadius, uiShadow, useEnter, useScene } from '../kit';

/**
 * Interfaz de chat ficticia: mensajes que entran (con indicador de escritura), un reloj que avanza
 * mientras nadie responde y un desenlace (el cliente se va). items = mensajes; los que empiezan por «>»
 * son del negocio · value = minutos de espera (reloj) · label = línea final del sistema.
 */
export const Chat: React.FC<{ scene: Scene; lang: 'es' | 'en' }> = ({ scene, lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const v = scene.visual;
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const wait = plan.extra.find((x) => x.key === 'wait');
  const end = plan.extra.find((x) => x.key === 'end');
  const areaTop = content.y + band.height + 24 * u;
  // Alto según el contenido: mensajes + desenlace, sin hueco vacío
  const avail = content.y + content.h - areaTop;
  const est = 112 * u + 56 * u + v.items.reduce((a, t) => a + (t.length > 26 ? 150 : 104) * u + 20 * u, 0) + (v.label ? 140 * u : 40 * u);
  const phoneH = Math.min(avail, Math.max(520 * u, est));
  // Centrado (ligeramente alto) en el espacio libre
  const phoneTop = areaTop + (avail - phoneH) * 0.35;
  const phoneW = vertical ? content.w * 0.8 : Math.min(640 * u, content.w * 0.45);
  const phoneX = vertical ? content.x : content.x + content.w * 0.12;
  const enterPhone = useEnter(0);
  const ended = end ? progress(frame, end.frame, end.frame + 8) : 0;
  const msgs = v.items.map((t) => ({ out: t.trim().startsWith('>'), text: t.trim().replace(/^>\s*/, '') }));
  const typingFor = (i: number) => {
    const at = plan.frames[i]!;
    return !msgs[i]!.out && frame >= at - 14 && frame < at;
  };
  const typing = msgs.some((_, i) => typingFor(i));
  const header = 112 * u;
  const pad = 28 * u;
  // Clock: avanza rápido desde el último mensaje hasta el desenlace
  const clockP = wait ? progress(frame, wait.frame, (end?.frame ?? durationInFrames - 10) - 4, (x) => x) : 0;
  const minutes = Math.round((v.value ?? 0) * clockP);
  const clockIn = useEnter(wait?.frame ?? 99999);
  const clock = 230 * u;
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={v.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <div
        style={{
          position: 'absolute',
          left: phoneX,
          top: phoneTop + lerp(enterPhone, 80 * u, 0),
          width: phoneW,
          height: phoneH,
          backgroundColor: p.surface,
          border: uiBorder(style, u, true),
          borderRadius: uiRadius(style, u, 1.2),
          boxShadow: uiShadow(style, u),
          overflow: 'hidden',
          opacity: enterPhone,
        }}
      >
        <div style={{ height: header, display: 'flex', alignItems: 'center', gap: 22 * u, padding: `0 ${pad}px`, borderBottom: uiBorder(style, u) === 'none' ? `${2 * u}px solid ${p.ink}14` : uiBorder(style, u), backgroundColor: style.surface.kind === 'outline' ? p.primary : 'transparent' }}>
          <div style={{ width: 64 * u, height: 64 * u, borderRadius: style.radius ? '50%' : 0, backgroundColor: p.ink, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="users" size={38 * u} color={p.background} stroke={2.2} />
          </div>
          <div>
            <div style={{ ...bodyType(style, 34 * u), color: style.surface.kind === 'outline' ? p.onPrimary : p.ink }}>{lang === 'es' ? 'Cliente' : 'Customer'}</div>
            <div style={{ ...labelType(style, 22 * u), color: style.surface.kind === 'outline' ? p.onPrimary : p.muted }}>
              {ended > 0.5 ? (lang === 'es' ? 'desconectado' : 'offline') : typing ? (lang === 'es' ? 'escribiendo…' : 'typing…') : lang === 'es' ? 'en línea' : 'online'}
            </div>
          </div>
        </div>
        <div style={{ position: 'absolute', left: pad, right: pad, top: header + pad, bottom: pad, display: 'flex', flexDirection: 'column', gap: 20 * u, opacity: lerp(ended, 1, 0.4) }}>
          {msgs.map((m, i) => {
            const at = plan.frames[i]!;
            const e = useEnter(at);
            if (typingFor(i)) return <Typing key={i} />;
            if (frame < at) return null;
            return (
              <div key={i} style={{ alignSelf: m.out ? 'flex-end' : 'flex-start', maxWidth: '82%', opacity: e, transform: `translateY(${lerp(e, 24 * u, 0)}px) scale(${lerp(e, 0.92, 1)})`, transformOrigin: m.out ? 'right bottom' : 'left bottom' }}>
                <div
                  style={{
                    ...bodyType(style, 34 * u),
                    textTransform: 'none',
                    lineHeight: 1.18,
                    padding: `${18 * u}px ${24 * u}px`,
                    backgroundColor: m.out ? p.primary : style.surface.kind === 'hud' ? `${p.primary}14` : p.background,
                    color: m.out ? p.onPrimary : p.ink,
                    border: style.surface.kind === 'outline' ? `${4 * u}px solid ${p.ink}` : style.surface.kind === 'hud' ? `${2 * u}px solid ${p.primary}55` : 'none',
                    borderRadius: style.radius ? 26 * u : 0,
                  }}
                >
                  {m.text}
                </div>
                <div style={{ ...labelType(style, 20 * u), textAlign: m.out ? 'right' : 'left', marginTop: 6 * u }}>
                  {m.out ? '✓✓ ' : ''}
                  {`10:${String(12 + i * 2).padStart(2, '0')}`}
                </div>
              </div>
            );
          })}
        </div>
        {end && ended > 0 && (
          <div style={{ position: 'absolute', left: pad, right: pad, bottom: 60 * u, display: 'flex', justifyContent: 'center', opacity: ended, transform: `scale(${lerp(ended, 1.15, 1)})` }}>
            <div style={{ ...labelType(style, 26 * u), color: p.onPrimary, backgroundColor: p.ink, padding: `${14 * u}px ${22 * u}px`, borderRadius: style.radius ? 40 * u : 0, display: 'flex', alignItems: 'center', gap: 14 * u, textTransform: 'uppercase' }}>
              <Icon name="cross" size={26 * u} color={p.primary} stroke={3} />
              <span style={{ color: p.background }}>{v.label}</span>
            </div>
          </div>
        )}
      </div>
      {wait && clockIn > 0 && (
        <div
          style={{
            position: 'absolute',
            left: vertical ? content.x + content.w - clock * 0.95 : phoneX + phoneW + 80 * u,
            top: vertical ? phoneTop + phoneH * 0.32 : phoneTop + phoneH * 0.25,
            width: clock,
            opacity: clockIn,
            transform: `scale(${lerp(clockIn, 0.6, 1)}) rotate(${style.surface.kind === 'outline' ? 4 : 0}deg)`,
            zIndex: 3,
          }}
        >
          <svg width={clock} height={clock} viewBox="0 0 100 100" style={{ overflow: 'visible' }}>
            <circle cx={50} cy={50} r={46} fill={highlightColor(style)} stroke={p.ink} strokeWidth={style.surface.kind === 'outline' ? 5 : 2} />
            {Array.from({ length: 12 }, (_, k) => (
              <line key={k} x1={50} y1={9} x2={50} y2={15} stroke={p.ink} strokeWidth={3} transform={`rotate(${k * 30} 50 50)`} />
            ))}
            <line x1={50} y1={50} x2={50} y2={18} stroke={p.ink} strokeWidth={4} strokeLinecap="square" transform={`rotate(${clockP * 360 * Math.max(1, (v.value ?? 0) / 10)} 50 50)`} />
            <line x1={50} y1={50} x2={50} y2={30} stroke={p.primary} strokeWidth={6} strokeLinecap="square" transform={`rotate(${clockP * 360 * Math.max(1, (v.value ?? 0) / 120)} 50 50)`} />
            <circle cx={50} cy={50} r={5} fill={p.ink} />
          </svg>
          <div style={{ marginTop: 16 * u, marginLeft: -40 * u, marginRight: -40 * u, whiteSpace: 'nowrap', textAlign: 'center', fontFamily: style.fonts.numeric, fontWeight: 700, fontSize: 56 * u, color: p.ink, fontVariantNumeric: 'tabular-nums', backgroundColor: style.surface.kind === 'outline' ? p.background : 'transparent', border: style.surface.kind === 'outline' ? `${5 * u}px solid ${p.ink}` : 'none' }}>
            +{minutes >= 60 ? `${Math.floor(minutes / 60)} h` : `${minutes} min`}
          </div>
        </div>
      )}
    </>
  );
};

const Typing: React.FC = () => {
  const frame = useCurrentFrame();
  const { style, layout } = useScene();
  const u = layout.u;
  const p = style.palette;
  return (
    <div style={{ alignSelf: 'flex-start', display: 'flex', gap: 10 * u, padding: `${22 * u}px ${26 * u}px`, backgroundColor: p.background, border: style.surface.kind === 'outline' ? `${4 * u}px solid ${p.ink}` : 'none', borderRadius: style.radius ? 26 * u : 0 }}>
      {[0, 1, 2].map((k) => (
        <div key={k} style={{ width: 14 * u, height: 14 * u, borderRadius: style.radius ? '50%' : 0, backgroundColor: p.ink, opacity: 0.3 + 0.7 * Math.max(0, Math.sin((frame - k * 3) / 3)) }} />
      ))}
    </div>
  );
};
