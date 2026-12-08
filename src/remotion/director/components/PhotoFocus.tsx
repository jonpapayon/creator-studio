import type { TimedScene } from '../../../shared/storyboard';
import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { displayType, Emphasis, labelType, lerp, progress, useAmp, useEnter, useScene } from '../kit';
import { StyledImage } from '../treatment';
import { KineticTitle } from './KineticTitle';

type Image = NonNullable<TimedScene['image']>;

/**
 * Photo focus. Tratamiento de imagen según el estilo:
 * - card: tarjeta redondeada con sombra suave, Ken Burns y parallax (Explainer)
 * - hard: blanco y negro de alto contraste, marco negro y sombra desplazada (Brutalist)
 * - hud: imagen monitorizada, desaturada, con tinte, líneas de barrido y corchetes (Digital)
 * - bleed: fotografía a sangre con degradado y titular encima (Documentary)
 * Sin foto pertinente, la escena cae a tipografía cinética.
 */
export const PhotoFocus: React.FC<{ text: string; emphasis: string | null; image: Image | null }> = ({ text, emphasis, image }) => {
  const { style } = useScene();
  if (!image) return <KineticTitle text={text} emphasis={emphasis} />;
  if (style.image.frame === 'bleed') return <BleedPhoto text={text} emphasis={emphasis} image={image} />;
  return <FramedPhoto text={text} emphasis={emphasis} image={image} />;
};

const FramedPhoto: React.FC<{ text: string; emphasis: string | null; image: Image }> = ({ text, emphasis, image }) => {
  const frame = useCurrentFrame();
  const { style, layout, durationInFrames, baseUrl } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const kind = style.image.frame;
  const enter = useEnter(0);
  const head = useEnter(kind === 'hard' ? 4 : 8);
  const par = useAmp(40);
  const t = progress(frame, 0, durationInFrames, (x) => x);
  const cardH = vertical ? content.h * 0.64 : content.h;
  const cardW = vertical ? content.w : content.w * 0.56;
  const headStyle: React.CSSProperties = {
    position: 'absolute',
    left: vertical ? content.x : content.x + cardW + 60 * u,
    top: vertical ? content.y + cardH + 50 * u : content.y,
    width: vertical ? content.w : content.w - cardW - 60 * u,
    height: vertical ? content.h - cardH - 50 * u : content.h,
    display: 'flex',
    alignItems: vertical ? 'flex-start' : 'center',
    ...displayType(style, Math.round((text.length > 34 ? 66 : 80) * u * (style.type.transform === 'uppercase' ? 0.92 : 1))),
    opacity: head,
    transform: `translateY(${lerp(head, 40 * u, 0) - t * par * 0.5}px)`,
  };
  const frameStyle: React.CSSProperties =
    kind === 'hard'
      ? { borderRadius: 0, border: `${6 * u}px solid ${p.ink}`, boxShadow: `${16 * u}px ${16 * u}px 0 ${p.primary}` }
      : kind === 'hud'
        ? { borderRadius: style.radius * u, border: `${2 * u}px solid ${p.primary}66` }
        : { borderRadius: style.radius * u, boxShadow: `0 ${30 * u}px ${70 * u}px rgba(20,22,28,0.22)` };
  // Brutalist entra de lado y en seco; los demás suben con parallax
  const move = kind === 'hard' ? `translateX(${lerp(enter, -120 * u, 0)}px) translateY(${-t * par * 0.6}px)` : `translateY(${lerp(enter, 80 * u, 0) - t * par}px) scale(${lerp(enter, 0.94, 1)})`;
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: content.x,
          top: content.y,
          width: cardW,
          height: cardH,
          overflow: 'hidden',
          opacity: kind === 'hard' ? Math.min(1, enter * 3) : enter,
          transform: move,
          backgroundColor: p.surface,
          ...frameStyle,
        }}
      >
        <StyledImage src={`${baseUrl}${image.file}`} video={image.video} imgStyle={{ transform: `scale(${1.14 - 0.1 * t}) translateX(${(t - 0.5) * 3}%)` }} />
        {kind === 'hud' && (
          <>
            <AbsoluteFill style={{ backgroundColor: p.primary, mixBlendMode: 'color', opacity: 0.22 }} />
            <AbsoluteFill style={{ backgroundImage: `repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0 ${2 * u}px, transparent ${2 * u}px ${5 * u}px)` }} />
            <div style={{ position: 'absolute', left: 0, right: 0, top: `${((frame / 90) % 1) * 100}%`, height: 3 * u, backgroundColor: p.primary, opacity: 0.35 }} />
            <div style={{ position: 'absolute', left: 18 * u, top: 14 * u, ...labelType(style, 22 * u), color: p.primary }}>● REC</div>
          </>
        )}
        {kind === 'hard' ? (
          <div style={{ position: 'absolute', left: 0, bottom: 0, padding: `${6 * u}px ${12 * u}px`, backgroundColor: p.ink, ...labelType(style, 20 * u), color: p.background }}>{image.label ?? (image.video ? 'Video' : 'Foto')}: {image.credit}</div>
        ) : (
          <div style={{ position: 'absolute', right: 18 * u, bottom: 14 * u, ...labelType(style, 20 * u), color: '#fff', textShadow: '0 1px 4px rgba(0,0,0,0.6)', opacity: 0.85 }}>{image.label ?? (image.video ? 'Video' : 'Foto')}: {image.credit}</div>
        )}
      </div>
      <div style={headStyle}>
        <span>
          <Emphasis text={text} emphasis={emphasis} />
        </span>
      </div>
    </>
  );
};

const BleedPhoto: React.FC<{ text: string; emphasis: string | null; image: Image }> = ({ text, emphasis, image }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { style, layout, durationInFrames, baseUrl } = useScene();
  const { u, content, vertical } = layout;
  const p = style.palette;
  const reveal = useEnter(0);
  const head = useEnter(10);
  const drift = useAmp(1);
  const t = progress(frame, 0, durationInFrames, (x) => x);
  const bg = p.background;
  // Degradado hacia el fondo en la mitad inferior: ahí van el titular y los subtítulos
  const shade = `linear-gradient(180deg, ${bg}33 0%, ${bg}00 22%, ${bg}99 40%, ${bg}E6 56%, ${bg} 100%)`;
  const titleW = vertical ? content.w : content.w * 0.62;
  // Sangre completa solo si la foto no hay que ampliarla más de 1,6×; si no (p. ej. horizontal de 1280 px en 9:16),
  // banda cinematográfica a todo el ancho que se funde con el fondo: nítida y sin bordes duros.
  const coverScale = image.width && image.height ? Math.max((width * 1.06) / image.width, (height * 1.06) / image.height) : Infinity;
  const band = coverScale > 1.6;
  const bandH = band ? (width * 1.06 * (image.height ?? 9)) / (image.width ?? 16) : 0;
  const kenBurns = `scale(${1.1 - 0.08 * t}) translate(${(t - 0.5) * 2.4 * drift}%, ${(0.5 - t) * 1.2}%)`;
  return (
    <>
      {band ? (
        <div
          style={{
            position: 'absolute',
            left: -width * 0.03,
            top: Math.max(0, content.y * 0.35),
            width: width * 1.06,
            height: bandH,
            overflow: 'hidden',
            opacity: reveal,
            WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 16%, #000 62%, transparent 100%)',
          }}
        >
          <StyledImage src={`${baseUrl}${image.file}`} video={image.video} imgStyle={{ transform: kenBurns }} />
        </div>
      ) : (
        /* Margen del 6 % para que la deriva de cámara nunca deje ver el borde */
        <div style={{ position: 'absolute', left: -width * 0.03, top: -height * 0.03, width: width * 1.06, height: height * 1.06, overflow: 'hidden', opacity: reveal }}>
          <StyledImage src={`${baseUrl}${image.file}`} video={image.video} imgStyle={{ transform: kenBurns }} />
          <AbsoluteFill style={{ background: shade }} />
        </div>
      )}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 40%, transparent 45%, rgba(0,0,0,0.5) 100%)' }} />
      <div
        style={{
          position: 'absolute',
          left: content.x,
          top: content.y + content.h * 0.45,
          width: titleW,
          height: content.h * 0.55,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          opacity: head,
          transform: `translateY(${lerp(head, 24 * u, 0)}px)`,
        }}
      >
        <div style={{ width: 120 * u * head, height: 2 * u, backgroundColor: p.primary, marginBottom: 28 * u }} />
        <div style={{ ...displayType(style, Math.round((text.length > 34 ? 70 : 84) * u)), textShadow: `0 ${2 * u}px ${20 * u}px rgba(0,0,0,0.6)` }}>
          <Emphasis text={text} emphasis={emphasis} />
        </div>
      </div>
      {/* Crédito arriba a la izquierda (desplazado del punto de acento del fondo): arriba a la derecha vive el motivo */}
      <div style={{ position: 'absolute', left: content.x + 40 * u, top: content.y - 60 * u, ...labelType(style, 20 * u), color: p.ink, textShadow: '0 1px 4px rgba(0,0,0,0.8)', opacity: 0.75 * head }}>{image.label ?? (image.video ? 'Video' : 'Foto')}: {image.credit}</div>
    </>
  );
};
