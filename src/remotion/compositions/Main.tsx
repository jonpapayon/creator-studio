import React, { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { Brand } from '../../shared/brand';
import type { Edl } from '../../shared/schemas';
import { DEFAULT_BRAND, makeTheme } from '../brand/theme';
import { BRollLayer } from '../components/BRollLayer';
import { PresenterTrack } from '../components/PresenterTrack';
import { GraphicsLayer } from '../graphics/GraphicsLayer';
import { Subtitles } from '../subtitles/Subtitles';

export interface MainProps {
  edl: Edl | null;
  brand: Brand;
  /** URL base (servidor local) desde la que se sirven los archivos del proyecto. */
  baseUrl: string;
  [key: string]: unknown;
}

const EndFade: React.FC<{ edl: Edl }> = ({ edl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const end = edl.transitions.find((t) => t.type === 'fade' && t.reason.startsWith('Cierre'));
  if (!end) return null;
  const o = interpolate(frame / fps, [end.at, end.at + end.duration], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return o > 0 ? <AbsoluteFill style={{ backgroundColor: '#000', opacity: o }} /> : null;
};

/**
 * Orden de capas (de abajo arriba):
 * presentador → B-roll → gráficos a pantalla completa → gráficos superiores → subtítulos → cierre.
 */
/** Carga las fuentes locales (OFL) de la marca antes de renderizar cualquier frame. */
function useBrandFonts(brand: Brand) {
  const [handle] = useState(() => delayRender('Cargando fuentes de marca'));
  useEffect(() => {
    const faces = [brand.fonts.display, brand.fonts.text].flatMap((f) =>
      f.files.map((file) => new FontFace(f.family, `url(${staticFile(file.file)}) format('woff2')`, { weight: String(file.weight), style: file.style })),
    );
    Promise.all(faces.map((f) => f.load().then((loaded) => document.fonts.add(loaded))))
      .catch((e) => console.error('Error cargando fuentes', e))
      .finally(() => continueRender(handle));
  }, [brand, handle]);
}

export const Main: React.FC<MainProps> = ({ edl, brand, baseUrl }) => {
  const b = brand ?? DEFAULT_BRAND;
  useBrandFonts(b);
  const theme = useMemo(() => makeTheme(b), [b]);
  if (!edl) {
    return (
      <AbsoluteFill style={{ backgroundColor: theme.c.black, color: theme.c.ivory, justifyContent: 'center', alignItems: 'center', fontFamily: theme.display, fontSize: 80 }}>
        Creator Studio
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <PresenterTrack edl={edl} baseUrl={baseUrl} />
      <BRollLayer edl={edl} baseUrl={baseUrl} theme={theme} />
      <GraphicsLayer edl={edl} theme={theme} placement="full" />
      <GraphicsLayer edl={edl} theme={theme} placement="overlay" />
      <Subtitles edl={edl} theme={theme} />
      <EndFade edl={edl} />
    </AbsoluteFill>
  );
};
