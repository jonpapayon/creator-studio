import { cachedGetJson } from './http-cache';
import type { SearchOptions, StockAsset, StockProvider } from './provider';
import { StockUnavailableError } from './provider';

/**
 * Proveedor Pexels usando únicamente su API oficial (https://www.pexels.com/api/).
 * Condiciones relevantes (Pexels License + API Terms):
 *  - Uso gratuito, sin atribución obligatoria, pero se acredita siempre a autores y a Pexels.
 *  - No vender copias sin modificar ni redistribuir como banco de imágenes.
 *  - Mostrar un enlace/mención visible a Pexels donde se use la API.
 *  - Respetar límites de tasa (por defecto 200 solicitudes/hora, 20 000/mes).
 */
export const PEXELS_LICENSE = 'Pexels License (https://www.pexels.com/license/) — uso gratuito, atribución a autor y Pexels';

interface PexelsVideo {
  id: number;
  width: number;
  height: number;
  url: string;
  duration: number;
  user: { name: string; url: string };
  video_files: Array<{ quality: string | null; file_type: string; width: number | null; height: number | null; fps?: number; link: string }>;
}
interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  alt: string | null;
  photographer: string;
  photographer_url: string;
  src: Record<string, string>;
}

/** "https://www.pexels.com/video/a-man-fishing-855564/" → "a man fishing" */
export function slugDescription(pageUrl: string): string {
  const seg = pageUrl.replace(/\/+$/, '').split('/').pop() ?? '';
  return seg.replace(/-?\d+$/, '').replace(/-/g, ' ').trim();
}

export function mapPexelsVideo(v: PexelsVideo): StockAsset {
  return {
    provider: 'pexels',
    id: String(v.id),
    kind: 'video',
    width: v.width,
    height: v.height,
    duration: v.duration,
    description: slugDescription(v.url),
    author: v.user?.name ?? 'Desconocido',
    authorUrl: v.user?.url,
    pageUrl: v.url,
    files: v.video_files
      .filter((f) => f.file_type === 'video/mp4' && f.width && f.height)
      .map((f) => ({ url: f.link, width: f.width!, height: f.height!, quality: f.quality ?? undefined, fps: f.fps })),
    license: PEXELS_LICENSE,
  };
}

export function mapPexelsPhoto(p: PexelsPhoto): StockAsset {
  const files = [
    { url: p.src.original!, width: p.width, height: p.height, quality: 'original' },
  ];
  if (p.src.large2x) {
    // large2x = 940px de alto * 2 aprox; se calcula proporcionalmente
    const h = 1880;
    files.unshift({ url: p.src.large2x, width: Math.round((p.width / p.height) * h), height: h, quality: 'large2x' });
  }
  return {
    provider: 'pexels',
    id: String(p.id),
    kind: 'photo',
    width: p.width,
    height: p.height,
    description: [p.alt ?? '', slugDescription(p.url)].join(' ').trim(),
    author: p.photographer,
    authorUrl: p.photographer_url,
    pageUrl: p.url,
    files,
    license: PEXELS_LICENSE,
  };
}

export class PexelsProvider implements StockProvider {
  readonly name = 'pexels';
  constructor(
    private readonly apiKey: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly cacheTtlHours = 24 * 7,
  ) {}

  get available(): boolean {
    return Boolean(this.apiKey);
  }

  private async get<T>(url: string): Promise<T> {
    if (!this.apiKey) throw new StockUnavailableError('PEXELS_API_KEY no configurada');
    return cachedGetJson<T>({ url, cacheKey: url, ttlHours: this.cacheTtlHours, providerLabel: 'Pexels', headers: { Authorization: this.apiKey }, fetchImpl: this.fetchImpl });
  }

  async searchVideos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    const u = new URL('https://api.pexels.com/videos/search');
    u.searchParams.set('query', query);
    u.searchParams.set('orientation', opts.orientation);
    u.searchParams.set('size', 'medium');
    u.searchParams.set('per_page', String(opts.perPage));
    if (opts.locale) u.searchParams.set('locale', opts.locale);
    const data = await this.get<{ videos: PexelsVideo[] }>(u.toString());
    return (data.videos ?? []).map(mapPexelsVideo);
  }

  async searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    const u = new URL('https://api.pexels.com/v1/search');
    u.searchParams.set('query', query);
    u.searchParams.set('orientation', opts.orientation);
    u.searchParams.set('size', 'large');
    u.searchParams.set('per_page', String(opts.perPage));
    if (opts.locale) u.searchParams.set('locale', opts.locale);
    const data = await this.get<{ photos: PexelsPhoto[] }>(u.toString());
    return (data.photos ?? []).map(mapPexelsPhoto);
  }
}
