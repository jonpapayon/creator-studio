import { cachedGetJson } from './http-cache';
import type { SearchOptions, StockAsset, StockFile, StockProvider } from './provider';
import { StockUnavailableError } from './provider';

/**
 * Proveedor Pixabay vía su API oficial (https://pixabay.com/api/docs/).
 * Condiciones aplicadas:
 *  - Las respuestas se cachean 24 h (obligatorio) y solo se busca lo necesario (sin descargas masivas).
 *  - No se enlaza en caliente: cada recurso usado se DESCARGA a la caché local.
 *  - Se indica siempre el origen: crédito visible en el video y en creditos.txt ("por <autor> vía Pixabay").
 *  - Content License: uso permitido dentro de una obra nueva (el video editado); prohibida la
 *    distribución del recurso tal cual. Revisar personas reconocibles, marcas y contexto político.
 *  - Límite por defecto: 100 solicitudes / 60 s por clave (HTTP 429 si se supera).
 */
export const PIXABAY_LICENSE = 'Pixabay Content License (https://pixabay.com/service/license-summary/) — por autor vía Pixabay';

interface PixabayVideoFile {
  url: string;
  width: number;
  height: number;
  size: number;
  thumbnail?: string;
}
interface PixabayVideoHit {
  id: number;
  pageURL: string;
  tags: string;
  duration: number;
  videos: Partial<Record<'large' | 'medium' | 'small' | 'tiny', PixabayVideoFile>>;
  user: string;
  user_id: number;
  views?: number;
  downloads?: number;
  likes?: number;
}
interface PixabayImageHit {
  id: number;
  pageURL: string;
  tags: string;
  largeImageURL: string;
  fullHDURL?: string;
  imageURL?: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
  previewURL?: string;
  webformatURL?: string;
  views?: number;
  downloads?: number;
  likes?: number;
}

const splitTags = (tags: string) => tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
const stats = (h: { views?: number; downloads?: number; likes?: number }) =>
  h.views == null && h.downloads == null && h.likes == null ? undefined : { views: h.views ?? 0, downloads: h.downloads ?? 0, likes: h.likes ?? 0 };

/** "https://pixabay.com/videos/man-fishing-lake-12345/" → "man fishing lake" */
export function pixabaySlug(pageURL: string): string {
  const seg = pageURL.replace(/\/+$/, '').split('/').pop() ?? '';
  return seg.replace(/-?\d+$/, '').replace(/-/g, ' ').trim();
}

const userUrl = (user: string, id: number) => `https://pixabay.com/users/${encodeURIComponent(user)}-${id}/`;

export function mapPixabayVideo(v: PixabayVideoHit): StockAsset {
  const files: StockFile[] = (['tiny', 'small', 'medium', 'large'] as const)
    .map((k) => v.videos[k])
    .filter((f): f is PixabayVideoFile => Boolean(f && f.url && f.width && f.height && f.size !== 0))
    .map((f) => ({ url: f.url, width: f.width, height: f.height, size: f.size }));
  const best = files[files.length - 1];
  return {
    provider: 'pixabay',
    id: String(v.id),
    kind: 'video',
    width: best?.width ?? 0,
    height: best?.height ?? 0,
    duration: v.duration,
    description: [v.tags.replace(/,/g, ' '), pixabaySlug(v.pageURL)].join(' ').trim(),
    author: v.user,
    authorUrl: userUrl(v.user, v.user_id),
    pageUrl: v.pageURL,
    files,
    license: PIXABAY_LICENSE,
    // Fotograma de la versión pequeña: suficiente para evaluar el encuadre sin descargar el clip
    preview: v.videos.tiny?.thumbnail || v.videos.small?.thumbnail || v.videos.medium?.thumbnail || undefined,
    tags: splitTags(v.tags),
    popularity: stats(v),
  };
}

/** Escala proporcional a un lado máximo (las URLs públicas de Pixabay limitan el tamaño). */
function fit(w: number, h: number, maxSide: number) {
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.round(w * s), height: Math.round(h * s) };
}

export function mapPixabayImage(p: PixabayImageHit): StockAsset {
  const files: StockFile[] = [{ url: p.largeImageURL, ...fit(p.imageWidth, p.imageHeight, 1280) }];
  // Solo con acceso completo aprobado por Pixabay
  if (p.fullHDURL) files.push({ url: p.fullHDURL, ...fit(p.imageWidth, p.imageHeight, 1920) });
  if (p.imageURL) files.push({ url: p.imageURL, width: p.imageWidth, height: p.imageHeight });
  return {
    provider: 'pixabay',
    id: String(p.id),
    kind: 'photo',
    width: p.imageWidth,
    height: p.imageHeight,
    description: [p.tags.replace(/,/g, ' '), pixabaySlug(p.pageURL)].join(' ').trim(),
    author: p.user,
    authorUrl: userUrl(p.user, p.user_id),
    pageUrl: p.pageURL,
    files,
    license: PIXABAY_LICENSE,
    // webformat de 340 px (las URLs de Pixabay admiten _340/_640/_960): solo para evaluar y mostrar resultados
    preview: p.webformatURL ? p.webformatURL.replace(/_640(\.\w+)$/, '_340$1') : p.previewURL,
    tags: splitTags(p.tags),
    popularity: stats(p),
  };
}

/** Filtros opcionales comunes a fotos y videos. */
function filters(opts: SearchOptions): Record<string, string> {
  const f: Record<string, string> = {};
  if (opts.category) f.category = opts.category;
  if (opts.editorsChoice) f.editors_choice = 'true';
  if (opts.order) f.order = opts.order;
  return f;
}

export class PixabayProvider implements StockProvider {
  readonly name = 'pixabay';
  constructor(
    private readonly apiKey: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  get available(): boolean {
    return Boolean(this.apiKey);
  }

  private async get<T>(endpoint: string, params: Record<string, string>): Promise<T> {
    if (!this.apiKey) throw new StockUnavailableError('PIXABAY_API_KEY no configurada');
    const u = new URL(endpoint);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const cacheKey = `pixabay:${u.pathname}?${u.searchParams.toString()}`; // sin la clave
    u.searchParams.set('key', this.apiKey);
    return cachedGetJson<T>({ url: u.toString(), cacheKey, ttlHours: 24, providerLabel: 'Pixabay', fetchImpl: this.fetchImpl });
  }

  async searchVideos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    // La API de video no filtra por orientación: se filtra por calidad en la evaluación.
    const data = await this.get<{ hits: PixabayVideoHit[] }>('https://pixabay.com/api/videos/', {
      q: query.slice(0, 100),
      lang: opts.locale ?? 'en',
      video_type: 'film',
      safesearch: 'true',
      min_height: String(opts.minHeight ?? 1080),
      ...(opts.minWidth ? { min_width: String(opts.minWidth) } : {}),
      ...filters(opts),
      per_page: String(Math.min(200, Math.max(3, opts.perPage))),
    });
    return (data.hits ?? []).map(mapPixabayVideo);
  }

  async searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    const data = await this.get<{ hits: PixabayImageHit[] }>('https://pixabay.com/api/', {
      q: query.slice(0, 100),
      lang: opts.locale ?? 'en',
      image_type: 'photo',
      // Sin acceso completo, las fotos llegan a 1280 px: solo las horizontales alcanzan calidad de tarjeta
      orientation: opts.photoOrientation ?? 'horizontal',
      safesearch: 'true',
      min_width: String(opts.minWidth ?? (opts.photoOrientation === 'vertical' ? 0 : 1280)),
      ...(opts.minHeight || opts.photoOrientation === 'vertical' ? { min_height: String(opts.minHeight ?? 1280) } : {}),
      ...filters(opts),
      per_page: String(Math.min(200, Math.max(3, opts.perPage))),
    });
    return (data.hits ?? []).map(mapPixabayImage);
  }
}
