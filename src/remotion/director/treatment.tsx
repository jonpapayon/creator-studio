import React, { useId } from 'react';
import { AbsoluteFill, Freeze, Img, OffthreadVideo, useCurrentFrame, useVideoConfig } from 'remotion';
import type { StyleSystem } from '../../shared/director-styles';
import { useScene } from './kit';

/**
 * Texturas de cuadro y tratamientos de imagen del sistema de estilos. Todo es SVG/CSS determinista
 * (el grano cambia de semilla por fotograma, como el de una película), sin recursos externos.
 */

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '');

/** Ruido fractal como imagen SVG embebida (para máscaras y fondos sin filtros por elemento). */
function noiseSvg(freq: number, seed: number, opacity: number, color = '#000'): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='2' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 ${hexRgb(color)[0]} 0 0 0 0 ${hexRgb(color)[1]} 0 0 0 0 ${hexRgb(color)[2]} 0 0 0 ${opacity} 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Textura superpuesta a toda la escena según el estilo. */
export const Texture: React.FC<{ style: StyleSystem; u: number }> = ({ style, u }) => {
  const frame = useCurrentFrame();
  const { kind, amount } = style.texture;
  if (kind === 'none' || amount <= 0) return null;
  const p = style.palette;
  const seed = frame % 6;
  const layers: React.ReactNode[] = [];
  const fill = (key: string, css: React.CSSProperties) => layers.push(<AbsoluteFill key={key} style={{ pointerEvents: 'none', ...css }} />);
  switch (kind) {
    case 'grain':
      fill('g', { backgroundImage: noiseSvg(0.9, seed, 0.55), backgroundSize: `${256 * u}px`, opacity: amount, mixBlendMode: 'overlay' });
      break;
    case 'paper':
      fill('fibres', { backgroundImage: noiseSvg(0.035, 3, 0.35, '#5a4630'), backgroundSize: `${512 * u}px`, opacity: amount * 0.6, mixBlendMode: 'multiply' });
      fill('tooth', { backgroundImage: noiseSvg(0.8, 7, 0.4), backgroundSize: `${256 * u}px`, opacity: amount * 0.5, mixBlendMode: 'multiply' });
      break;
    case 'halftone':
      fill('dots', { backgroundImage: `radial-gradient(${p.ink} 22%, transparent 24%)`, backgroundSize: `${9 * u}px ${9 * u}px`, opacity: amount * 0.18, mixBlendMode: 'multiply' });
      break;
    case 'scanlines':
      fill('lines', { backgroundImage: `repeating-linear-gradient(180deg, rgba(0,0,0,0.5) 0 ${1.5 * u}px, transparent ${1.5 * u}px ${4 * u}px)`, opacity: amount * 0.6 });
      break;
    case 'vhs': {
      const roll = ((frame * 7) % 1920) / 1920;
      fill('lines', { backgroundImage: `repeating-linear-gradient(180deg, rgba(0,0,0,0.35) 0 ${2 * u}px, transparent ${2 * u}px ${5 * u}px)`, opacity: amount * 0.55 });
      fill('grain', { backgroundImage: noiseSvg(0.85, seed, 0.6), backgroundSize: `${256 * u}px`, opacity: amount * 0.8, mixBlendMode: 'overlay' });
      fill('band', { background: `linear-gradient(180deg, transparent ${roll * 100 - 4}%, rgba(255,255,255,0.10) ${roll * 100}%, transparent ${roll * 100 + 3}%)`, mixBlendMode: 'screen' });
      fill('vignette', { background: 'radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(30,15,5,0.45) 100%)', opacity: amount * 1.4 });
      break;
    }
    case 'riso':
      fill('ink', { backgroundImage: noiseSvg(0.75, seed, 0.7, p.primary), backgroundSize: `${256 * u}px`, opacity: amount * 0.5, mixBlendMode: 'multiply' });
      fill('grain', { backgroundImage: noiseSvg(1.1, seed + 3, 0.5), backgroundSize: `${256 * u}px`, opacity: amount * 0.6, mixBlendMode: 'overlay' });
      break;
  }
  return <>{layers}</>;
};

/** Filtro SVG de duotono: luminancia → degradado entre dos colores. */
const DuotoneFilter: React.FC<{ id: string; dark: string; light: string }> = ({ id, dark, light }) => {
  const [r0, g0, b0] = hexRgb(dark);
  const [r1, g1, b1] = hexRgb(light);
  return (
    <svg width={0} height={0} style={{ position: 'absolute' }}>
      <filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 1 0" />
        <feComponentTransfer>
          <feFuncR type="table" tableValues={`${r0} ${r1}`} />
          <feFuncG type="table" tableValues={`${g0} ${g1}`} />
          <feFuncB type="table" tableValues={`${b0} ${b1}`} />
        </feComponentTransfer>
      </filter>
    </svg>
  );
};

/**
 * Imagen con el tratamiento del estilo de la escena. Ocupa su contenedor (como el `Img` que sustituye);
 * `imgStyle` lleva el encuadre y el movimiento (Ken Burns, parallax) de cada componente.
 */
export const StyledImage: React.FC<{ src: string; imgStyle?: React.CSSProperties; video?: { durationSec: number } | null }> = ({ src, imgStyle, video = null }) => {
  const { style, layout, index } = useScene();
  const id = safeId(useId());
  const u = layout.u;
  const p = style.palette;
  const t = style.image.treatment;
  // Video: el mismo tratamiento sobre el clip; la segunda pasada de «print» se omite (dos decodificaciones del mismo clip)
  const media = (st: React.CSSProperties, secondPass = false) => (video ? (secondPass ? null : <ClipVideo src={src} durationSec={video.durationSec} style={st} />) : <Img src={src} style={st} />);
  const base: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', filter: style.image.filter, ...imgStyle };
  const wrap: React.CSSProperties = { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' };
  switch (t) {
    case 'duotone': {
      const [dark, light] = style.image.duotone ?? [p.ink, p.primary];
      return (
        <div style={wrap}>
          <DuotoneFilter id={id} dark={dark} light={light} />
          {media({ ...base, filter: `${style.image.filter === 'none' ? '' : style.image.filter} url(#${id})`.trim() })}
        </div>
      );
    }
    case 'halftone':
      return (
        <div style={wrap}>
          {media(base)}
          <AbsoluteFill style={{ backgroundImage: `radial-gradient(circle, transparent 38%, ${p.background} 41%)`, backgroundSize: `${7 * u}px ${7 * u}px`, opacity: 0.55, mixBlendMode: 'lighten' }} />
        </div>
      );
    case 'print':
      // Impresión offset con registro desplazado: una segunda pasada en el color de señal, corrida unos píxeles
      return (
        <div style={wrap}>
          {media(base)}
          <AbsoluteFill style={{ mixBlendMode: 'multiply', opacity: 0.45, transform: `translate(${5 * u}px, ${-3 * u}px)` }}>
            <DuotoneFilter id={id} dark={p.primary} light="#ffffff" />
            {media({ ...base, filter: `url(#${id})` }, true)}
          </AbsoluteFill>
          <AbsoluteFill style={{ backgroundImage: noiseSvg(0.9, 2, 0.5), backgroundSize: `${256 * u}px`, opacity: 0.35, mixBlendMode: 'multiply' }} />
        </div>
      );
    case 'cutout': {
      // Recorte de revista: borde de papel, giro leve y cinta adhesiva
      const rot = (index % 2 === 0 ? -1 : 1) * (1.2 + (index % 3) * 0.6);
      return (
        <div style={{ ...wrap, overflow: 'visible' }}>
          <div style={{ position: 'absolute', inset: 0, padding: 12 * u, backgroundColor: '#FBF8F1', transform: `rotate(${rot}deg)`, boxShadow: `${6 * u}px ${9 * u}px 0 rgba(0,0,0,0.22)` }}>
            <div style={{ width: '100%', height: '100%', overflow: 'hidden' }}>
              {media(base)}
            </div>
          </div>
          <div style={{ position: 'absolute', top: -14 * u, left: '38%', width: '24%', height: 34 * u, backgroundColor: `${p.accent}CC`, transform: `rotate(${-rot * 2}deg)` }} />
        </div>
      );
    }
    case 'grain':
      return (
        <div style={wrap}>
          {media(base)}
          <AbsoluteFill style={{ backgroundImage: noiseSvg(0.9, index % 5, 0.6), backgroundSize: `${256 * u}px`, opacity: 0.32, mixBlendMode: 'overlay' }} />
        </div>
      );
    default:
      return media(base);
  }
};

/**
 * Clip de stock al ritmo de la escena: si el clip es más corto que la escena (más la transición de salida), se
 * ralentiza hasta 0,6× y, si aun así no llega, se congela en su último fotograma. Siempre sin audio.
 */
const ClipVideo: React.FC<{ src: string; durationSec: number; style: React.CSSProperties }> = ({ src, durationSec, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { durationInFrames } = useScene();
  const need = durationInFrames + 20;
  const clipFrames = Math.max(1, Math.floor(durationSec * fps) - 2);
  const rate = Math.min(1, Math.max(0.6, clipFrames / need));
  const last = Math.floor(clipFrames / rate) - 1;
  return (
    <Freeze frame={last} active={frame > last}>
      <OffthreadVideo src={src} muted playbackRate={rate} style={style} />
    </Freeze>
  );
};
