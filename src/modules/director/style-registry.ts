import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PATHS } from '../../shared/paths';
import { composeDirection, directionId, STYLES, type StyleSystem } from '../../shared/director-styles';
import { DirectionSchema, type Direction, type Storyboard, type VideoRequest } from '../../shared/storyboard';

/**
 * Registro de estilos del servidor: los integrados (director-styles.ts) más las direcciones personalizadas
 * del usuario, guardadas como JSON en library/styles/<id>.json. Una dirección personalizada es una
 * Direction con nombre (base + mezclas por dimensión + ajustes), así que nunca duplica código de estilo.
 */
export const CUSTOM_STYLES_DIR = path.join(path.dirname(PATHS.musicLibrary), 'styles');

export const CustomStyleSchema = z.object({
  id: z.string().regex(/^custom-[a-z0-9-]{2,40}$/),
  name: z.string().trim().min(2).max(60),
  description: z.string().max(300).default(''),
  direction: DirectionSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CustomStyle = z.infer<typeof CustomStyleSchema>;

export function listCustomStyles(): CustomStyle[] {
  if (!fs.existsSync(CUSTOM_STYLES_DIR)) return [];
  return fs
    .readdirSync(CUSTOM_STYLES_DIR)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      const r = CustomStyleSchema.safeParse(JSON.parse(fs.readFileSync(path.join(CUSTOM_STYLES_DIR, f), 'utf8')));
      return r.success ? [r.data] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

export function saveCustomStyle(input: { id?: string; name: string; description?: string; direction: Direction }): CustomStyle {
  const direction = DirectionSchema.parse(input.direction);
  if (direction.base.startsWith('custom-')) throw new Error('Una dirección personalizada debe partir de un estilo integrado.');
  for (const b of direction.blend) if (!STYLES[b.style]) throw new Error(`Estilo desconocido en la mezcla: ${b.style}`);
  if (!STYLES[direction.base]) throw new Error(`Estilo base desconocido: ${direction.base}`);
  const id = input.id ?? `custom-${slug(input.name) || 'direccion'}`;
  const prev = listCustomStyles().find((c) => c.id === id);
  const now = new Date().toISOString();
  const style = CustomStyleSchema.parse({ id, name: input.name, description: input.description ?? '', direction: { ...direction, name: input.name }, createdAt: prev?.createdAt ?? now, updatedAt: now });
  fs.mkdirSync(CUSTOM_STYLES_DIR, { recursive: true });
  fs.writeFileSync(path.join(CUSTOM_STYLES_DIR, `${id}.json`), JSON.stringify(style, null, 2));
  return style;
}

export function deleteCustomStyle(id: string): void {
  if (!/^custom-[a-z0-9-]+$/.test(id)) throw new Error('Id no válido');
  const f = path.join(CUSTOM_STYLES_DIR, `${id}.json`);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

/** Sistema de diseño por id: integrado o personalizado (compuesto). */
export function lookupStyle(id: string): StyleSystem | undefined {
  if (STYLES[id]) return STYLES[id];
  const custom = listCustomStyles().find((c) => c.id === id);
  if (!custom) return undefined;
  return { ...composeDirection(custom.direction, (x) => STYLES[x]), id: custom.id, name: custom.name, family: 'Dirección personalizada' };
}

/** Dirección efectiva de una petición o storyboard (la explícita o la del estilo elegido). */
export function directionOf(o: { style: string; direction?: Direction | null }): Direction {
  if (o.direction) return o.direction;
  return { base: o.style === 'auto' ? 'explainer-motion' : o.style, blend: [], looks: [], overrides: {} };
}

/** Estilo principal resuelto de una petición o storyboard. */
export function resolveMainStyle(o: { style: string; direction?: Direction | null }): StyleSystem {
  const d = directionOf(o);
  return composeDirection(d, lookupStyle);
}

/** Estilos resueltos de un storyboard (principal + looks por escena) para la línea de tiempo. */
export function resolveStoryboardStyles(sb: Pick<Storyboard, 'style' | 'direction' | 'scenes'>): { key: string; styles: Record<string, StyleSystem> } {
  const main = resolveMainStyle(sb);
  const key = sb.direction ? directionId(sb.direction) : sb.style;
  const styles: Record<string, StyleSystem> = { [key]: main };
  const looks = new Set([...(sb.direction?.looks ?? []), ...sb.scenes.map((s) => s.look).filter((x): x is string => !!x)]);
  for (const id of looks) {
    const st = lookupStyle(id);
    if (st) styles[id] = st;
  }
  return { key, styles };
}

/**
 * Estilos que dieron su aspecto a los últimos proyectos (más recientes primero): la base y también los
 * estilos de los que se tomó paleta, tipografía o fondo (lo que más se nota a la vista). Así una mezcla
 * con la misma paleta cuenta como repetición aunque cambie la base.
 */
export function recentStyles(projects: Array<{ request?: Pick<VideoRequest, 'style' | 'direction'> | null }>, n = 3): string[] {
  const visible = new Set(['palette', 'typography', 'backdrop']);
  return projects
    .flatMap((p) => {
      if (!p.request) return [];
      const d = p.request.direction;
      if (!d) return p.request.style === 'auto' ? [] : [p.request.style];
      return [d.base, ...d.blend.filter((b) => b.dims.some((x) => visible.has(x))).map((b) => b.style)];
    })
    .filter((x, i, all) => !!x && all.indexOf(x) === i)
    .slice(0, n);
}
