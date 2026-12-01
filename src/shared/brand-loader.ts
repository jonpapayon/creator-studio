import fs from 'node:fs';
import path from 'node:path';
import { BrandSchema, type Brand } from './brand';
import { PATHS } from './paths';
import { DIRECTOR_FONT_FILES, STYLES } from './director-styles';
import type { StyleId } from './storyboard';

/**
 * Sistema de diseño común: una marca «style:<estilo>» se deriva de los tokens del estilo del Director
 * (colores, tipografías y subtítulos), para que los videos grabados del Smart Video Editor compartan
 * identidad con los del Director sin duplicar definiciones.
 */
export function brandFromStyle(styleId: string, base?: Brand): Brand {
  const st = STYLES[styleId as StyleId];
  if (!st) throw new Error(`Estilo desconocido: ${styleId}`);
  const p = st.palette;
  const light = luminance(p.background) > luminance(p.ink);
  const files = (family: string) => {
    const name = family.split(',')[0]!.replace(/'/g, '').trim();
    return { family: name, files: DIRECTOR_FONT_FILES.filter((f) => f.family === name).map((f) => ({ file: f.file, weight: f.weight, style: f.style ?? 'normal' })) };
  };
  return {
    id: `style:${st.id}`,
    name: base?.name ?? st.name.toUpperCase(),
    tagline: base?.tagline ?? '',
    colors: { black: light ? p.ink : p.background, ivory: light ? p.background : p.ink, gold: p.primary, gray: p.muted, white: '#FFFFFF' },
    fonts: { display: files(st.fonts.display), text: files(st.fonts.text) },
    subtitles: { weight: 700, size: 70, activeColor: light ? p.background : p.ink, baseColor: '#FFFFFF', emphasisColor: p.primary },
    stockBlocklist: base?.stockBlocklist ?? [],
  };
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function loadBrand(id: string): Brand {
  if (id.startsWith('style:')) {
    // Nombre y lista de bloqueo de la marca por defecto; colores y tipografías del estilo
    const base = fs.existsSync(path.join(PATHS.brands, 'jonatan-constantino.json')) ? loadBrand('jonatan-constantino') : undefined;
    return brandFromStyle(id.slice('style:'.length), base);
  }
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Identificador de marca inválido: ${id}`);
  const file = path.join(PATHS.brands, `${id}.json`);
  if (!fs.existsSync(file)) throw new Error(`No existe la marca ${id} (${file})`);
  return BrandSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}
