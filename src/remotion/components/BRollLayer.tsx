import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BRoll, Edl } from '../../shared/schemas';
import { SAFE, type Theme } from '../brand/theme';

const Media: React.FC<{ b: BRoll; baseUrl: string; style: React.CSSProperties }> = ({ b, baseUrl, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const len = (b.end - b.start) * fps;
  if (b.kind === 'video') {
    return <OffthreadVideo src={baseUrl + b.file} muted trimBefore={Math.round(b.clipOffset * fps)} style={{ ...style, objectFit: 'cover' }} />;
  }
  // Fotografía: movimiento lento (Ken Burns) para que no parezca una diapositiva; sin deformar (cover).
  const scale = interpolate(frame, [0, len], [1.0, 1.08], { extrapolateRight: 'clamp' });
  return <Img src={baseUrl + b.file} style={{ ...style, objectFit: 'cover', transform: `scale(${scale})` }} />;
};

const Credit: React.FC<{ b: BRoll; theme: Theme }> = ({ b, theme }) => (
  <div
    style={{
      position: 'absolute',
      left: SAFE.left,
      top: SAFE.top - 70,
      fontFamily: theme.text,
      fontWeight: 600,
      fontSize: 24,
      color: 'rgba(241,237,227,0.85)',
      textShadow: '0 1px 6px rgba(0,0,0,0.6)',
      letterSpacing: 0.3,
    }}
  >
    {b.kind === 'video' ? 'Video' : 'Foto'}: {b.credit.author} · {b.credit.provider}
  </div>
);

const BRollItem: React.FC<{ b: BRoll; baseUrl: string; theme: Theme; fade: boolean }> = ({ b, baseUrl, theme, fade }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const len = Math.round((b.end - b.start) * fps);
  const fadeFrames = fade ? Math.round(0.2 * fps) : 0;
  const opacity = fadeFrames
    ? interpolate(frame, [0, fadeFrames, len - fadeFrames, len], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
    : 1;
  if (b.layout === 'full') {
    return (
      <AbsoluteFill style={{ opacity, backgroundColor: theme.c.black }}>
        <Media b={b} baseUrl={baseUrl} style={{ width: '100%', height: '100%' }} />
        {/* Viñeta sutil para legibilidad de subtítulos */}
        <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.25) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)' }} />
        <Credit b={b} theme={theme} />
      </AbsoluteFill>
    );
  }
  // Tarjeta editorial: el recurso enmarcado sobre fondo marfil (fotografías u horizontales).
  const enter = interpolate(frame, [0, Math.round(0.35 * fps)], [0, 1], { extrapolateRight: 'clamp', easing: Easing.bezier(0.2, 0.8, 0.2, 1) });
  // La tarjeta deja libre la zona de gráficos superiores y termina antes de los subtítulos
  const ratio = Math.min(1.25, Math.max(0.75, b.height / b.width));
  const top = SAFE.top + 150;
  const maxH = 1150 - top;
  const cardW = Math.min(1080 - 2 * 90, maxH / ratio);
  const left = (1080 - cardW) / 2;
  return (
    <AbsoluteFill style={{ opacity, backgroundColor: theme.c.ivory }}>
      <div
        style={{
          position: 'absolute',
          left,
          top: top + (1 - enter) * 40,
          width: cardW,
          height: cardW * ratio,
          borderRadius: 28,
          overflow: 'hidden',
          boxShadow: '0 30px 60px rgba(23,23,23,0.25)',
          opacity: enter,
        }}
      >
        <Media b={b} baseUrl={baseUrl} style={{ width: '100%', height: '100%' }} />
      </div>
      <div style={{ position: 'absolute', left, top: top + cardW * ratio + 24, fontFamily: theme.text, fontSize: 24, fontWeight: 600, color: theme.c.gray, letterSpacing: 0.3, opacity: enter }}>
        {b.kind === 'video' ? 'Video' : 'Foto'}: {b.credit.author} · {b.credit.provider}
      </div>
    </AbsoluteFill>
  );
};

export const BRollLayer: React.FC<{ edl: Edl; baseUrl: string; theme: Theme }> = ({ edl, baseUrl, theme }) => {
  const { fps } = useVideoConfig();
  return (
    <>
      {edl.broll.map((b) => {
        const from = Math.round(b.start * fps);
        const dur = Math.round(b.end * fps) - from;
        if (dur <= 0) return null;
        const fade = edl.transitions.some((t) => t.type === 'fade' && Math.abs(t.at - b.start) < 0.05);
        return (
          <Sequence key={b.id} from={from} durationInFrames={dur} name={`B-roll ${b.concept}`} premountFor={Math.round(fps)}>
            <BRollItem b={b} baseUrl={baseUrl} theme={theme} fade={fade} />
          </Sequence>
        );
      })}
    </>
  );
};
