import type { Brand } from '../../shared/brand';

/** Zonas seguras para Reels / Shorts en 1080x1920 (interfaces de las apps). */
export const SAFE = {
  top: 230,
  bottom: 400,
  right: 150,
  left: 70,
};

export interface Theme {
  brand: Brand;
  display: string;
  text: string;
  c: Brand['colors'];
}

export function makeTheme(brand: Brand): Theme {
  return {
    brand,
    display: `'${brand.fonts.display.family}', Georgia, serif`,
    text: `'${brand.fonts.text.family}', -apple-system, Helvetica, Arial, sans-serif`,
    c: brand.colors,
  };
}

export const DEFAULT_BRAND: Brand = {
  id: 'jonatan-constantino',
  name: 'JONATAN CONSTANTINO',
  tagline: 'Curiosidad para entender el mundo',
  colors: { black: '#171717', ivory: '#F1EDE3', gold: '#B88A53', gray: '#69747B', white: '#FFFFFF' },
  fonts: {
    display: { family: 'DM Serif Display', files: [{ file: 'fonts/dm-serif-display-400.woff2', weight: 400, style: 'normal' }, { file: 'fonts/dm-serif-display-400-italic.woff2', weight: 400, style: 'italic' }] },
    text: { family: 'Inter', files: [{ file: 'fonts/inter-400.woff2', weight: 400, style: 'normal' }, { file: 'fonts/inter-600.woff2', weight: 600, style: 'normal' }, { file: 'fonts/inter-700.woff2', weight: 700, style: 'normal' }, { file: 'fonts/inter-800.woff2', weight: 800, style: 'normal' }] },
  },
  subtitles: { weight: 700, size: 70, activeColor: '#F1EDE3', baseColor: '#FFFFFF', emphasisColor: '#D9AE73' },
  stockBlocklist: [],
};
