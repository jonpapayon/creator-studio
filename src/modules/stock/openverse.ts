import { cachedGetJson } from './http-cache';
import type { SearchOptions, StockAsset, StockProvider } from './provider';

/**
 * Openverse (api.openverse.org, sin clave): buscador de obras con licencia abierta (Flickr, Wikimedia Commons,
 * museos…). Solo se piden licencias que permiten uso comercial y adaptación SIN obligar a licenciar el video igual:
 * CC BY, CC0 y dominio público (PDM). Se excluyen BY-SA (compartir igual), NC y ND.
 * CC BY exige atribución: autor, título, fuente y licencia viajan en el crédito (en pantalla y en creditos.txt).
 * No está curado (fotos editoriales, personas reconocibles): el Director solo lo usa con revisión visual activa.
 * Solo fotos (category=photograph). Acceso anónimo: 100 peticiones/min y 1000/día; el Director lo consulta con moderación.
 */
const API = 'https://api.openverse.org/v1/images/';
export const OPENVERSE_LICENSES = ['by', 'cc0', 'pdm'] as const;

interface OvTag {
  name: string;
  accuracy: number | null;
}
interface OvImage {
  id: string;
  title?: string | null;
  foreign_landing_url?: string | null;
  url?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  license: string;
  license_version?: string | null;
  license_url: string;
  provider?: string | null;
  source?: string | null;
  filetype?: string | null;
  tags?: OvTag[];
  attribution: string;
  mature: boolean;
  height?: number | null;
  width?: number | null;
  thumbnail: string;
}

/** «CC BY 2.0», «CC0 1.0», «Dominio público». */
export function licenseLabel(license: string, version?: string | null): string {
  const l = license.toLowerCase();
  if (l === 'pdm') return 'Dominio público (PDM)';
  if (l === 'cc0') return `CC0${version ? ` ${version}` : ''}`;
  return `CC ${l.toUpperCase()}${version ? ` ${version}` : ''}`;
}

/** Términos que descartan un resultado: contenido sexual, política y personas públicas, violencia (Openverse no está curado). */
const SENSITIVE = /\b(nude|nudity|naked|sexy|erotic|fetish|lingerie|crossdress\w*|sissy|bdsm|porn\w*|topless|president|vice president|senator|congress\w*|governor|minister|parliament|campaign|rally|protest\w*|election|politic\w*|trump|biden|pence|obama|gun|guns|rifle|weapon\w*|blood|corpse|funeral|military|soldier\w*|police)\b/i;

const QUERY_STOP = new Set(['the', 'and', 'with', 'for', 'from', 'into', 'over', 'under', 'small', 'big', 'large', 'person', 'people', 'man', 'woman', 'someone', 'talking', 'looking', 'holding', 'using', 'paying', 'working']);

/** Openverse exige que coincidan todos los términos: la búsqueda se reduce a los 3 sustantivos más concretos. */
export function compactQuery(q: string): string {
  const words = q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !QUERY_STOP.has(w));
  return [...new Set(words)].slice(0, 3).join(' ') || q;
}

export function mapOpenverseImage(r: OvImage): StockAsset | null {
  if (SENSITIVE.test(`${r.title ?? ''} ${(r.tags ?? []).map((t) => t.name).join(' ')}`)) return null;
  if (!r.url || r.mature || !(OPENVERSE_LICENSES as readonly string[]).includes(r.license.toLowerCase())) return null;
  if (r.filetype && !/^(jpe?g|png)$/i.test(r.filetype)) return null;
  const w = r.width ?? 0;
  const h = r.height ?? 0;
  // Etiquetas humanas primero; las automáticas solo si son fiables (las de baja precisión meten ruido en la pertinencia)
  const tags = (r.tags ?? [])
    .filter((t) => t.accuracy == null || t.accuracy >= 0.9)
    .sort((a, b) => (a.accuracy == null ? 0 : 1) - (b.accuracy == null ? 0 : 1))
    .map((t) => t.name.toLowerCase().trim())
    .filter((t, i, all) => t && t.length <= 40 && all.indexOf(t) === i)
    .slice(0, 14);
  const title = (r.title ?? '').trim();
  const lic = licenseLabel(r.license, r.license_version);
  return {
    provider: 'openverse',
    id: r.id,
    kind: 'photo',
    width: w,
    height: h,
    description: [title, ...tags].filter(Boolean).join(', '),
    author: (r.creator ?? '').trim() || (r.source ?? 'Openverse'),
    authorUrl: r.creator_url ?? undefined,
    pageUrl: r.foreign_landing_url ?? `https://openverse.org/image/${r.id}`,
    files: [{ url: r.url, width: w, height: h }],
    license: `${lic} — ${r.license_url}`,
    attribution: r.attribution,
    origin: r.source ?? r.provider ?? undefined,
    preview: r.thumbnail,
    tags,
  };
}

export class OpenverseProvider implements StockProvider {
  readonly name = 'openverse';
  readonly available = true;
  constructor(
    private readonly fetchImpl?: typeof fetch,
    private readonly retryMs = 2000,
  ) {}

  async searchVideos(): Promise<StockAsset[]> {
    return [];
  }

  async searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    const p = new URLSearchParams({
      q: compactQuery(query).slice(0, 200),
      license: OPENVERSE_LICENSES.join(','),
      category: 'photograph',
      mature: 'false',
      // filter_dead duplica la latencia (comprueba enlaces en el servidor); un enlace caído se resuelve al descargar
      filter_dead: 'false',
      page_size: String(Math.min(20, opts.perPage)),
    });
    if (opts.orientation !== 'square') p.set('aspect_ratio', opts.orientation === 'portrait' ? 'tall' : 'wide');
    const url = `${API}?${p}`;
    const get = () => cachedGetJson<{ results?: OvImage[] }>({ url, cacheKey: `openverse:${url}`, ttlHours: 24, providerLabel: 'Openverse', fetchImpl: this.fetchImpl });
    let data: { results?: OvImage[] };
    try {
      data = await get();
    } catch (e) {
      // La búsqueda de Openverse da 502/504 intermitentes: un reintento tras una pausa corta
      if (!/respondió 5\d\d/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, this.retryMs));
      data = await get();
    }
    // Flickr llega a Openverse en 1024 px: suficiente para tarjetas y marcos, no para sangre completa en 1080×1920
    const min = opts.minWidth ?? 1000;
    return (data.results ?? []).map(mapOpenverseImage).filter((a): a is StockAsset => !!a && a.width >= min);
  }
}
