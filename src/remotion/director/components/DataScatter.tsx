import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { Scene } from '../../../shared/storyboard';
import { Headline, headlineBand, labelType, lerp, rand, sceneCues, useEnter, useScene } from '../kit';
import { InfoCard, scatterSpots } from './InfoCards';

/**
 * Información dispersa: tarjetas de datos del negocio (chats, tickets, citas, clientes, hojas, cancelaciones)
 * que aparecen cuando la voz las nombra y quedan flotando, desordenadas y sin conexión. Contadores que suben
 * y marcas «sin conexión» refuerzan que la información se acumula pero no se usa.
 */
export const DataScatter: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words, durationInFrames, index } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const plan = sceneCues(scene, words, fps, durationInFrames);
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const area = { x: content.x, y: content.y + band.height + 20 * u, w: content.w, h: content.y + content.h - (content.y + band.height + 20 * u) };
  const spots = scatterSpots(scene.visual.items.length, index + 1);
  const cardW = (vertical ? 0.46 : 0.3) * area.w;
  const t = frame / fps;
  const appeared = plan.frames.filter((f) => frame >= f).length;
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={scene.visual.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      {scene.visual.items.map((label, i) => {
        const at = plan.frames[i]!;
        const e = useEnter(at);
        if (frame < at) return null;
        const s = spots[i]!;
        // Deriva lenta e independiente: nada está alineado con nada
        const dx = Math.sin(t * 0.7 + i * 1.7) * 14 * u;
        const dy = Math.cos(t * 0.55 + i * 2.3) * 12 * u;
        const fromX = (rand(i * 3.3) > 0.5 ? 1 : -1) * 300 * u;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: area.x + s.x * area.w + lerp(e, fromX, 0) + dx,
              top: area.y + s.y * area.h + lerp(e, 120 * u, 0) + dy,
              transform: `rotate(${lerp(e, s.r * 2.5, s.r)}deg) scale(${lerp(e, 0.7, 1)})`,
              opacity: Math.min(1, e * 1.4),
              zIndex: i,
            }}
          >
            <InfoCard label={label} style={style} u={u} w={cardW} seed={i + 1} />
            {/* Marca de «sin conexión» en la esquina */}
            <div style={{ position: 'absolute', right: -14 * u, top: -14 * u, width: 34 * u, height: 34 * u, borderRadius: '50%', backgroundColor: p.ink, color: p.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: style.fonts.label, fontWeight: 700, fontSize: 22 * u, opacity: e }}>
              ×
            </div>
          </div>
        );
      })}
      <div style={{ position: 'absolute', left: content.x, top: content.y + content.h - 30 * u, ...labelType(style, 24 * u), color: p.ink, display: 'flex', gap: 10 * u }}>
        {/* Sin rótulos inventados: un punto hueco por elemento disperso, que se marca al aparecer (ninguno conectado) */}
        {Array.from({ length: scene.visual.items.length }, (_, k) => (
          <span key={k} style={{ width: 16 * u, height: 16 * u, borderRadius: style.radius ? '50%' : 0, border: `${2 * u}px solid ${k < appeared ? p.primary : p.ink}` }} />
        ))}
      </div>
    </>
  );
};
