import { cachedGetJson } from './http-cache';
import type { SearchOptions, StockAsset, StockProvider } from './provider';

/**
 * NASA Image and Video Library (images-api.nasa.gov, sin clave). El material de la NASA no tiene derechos de autor
 * en EE. UU. salvo que se indique lo contrario; las reglas de uso piden no insinuar respaldo de la NASA ni usar sus
 * logotipos. Por eso se descartan los registros que mencionan copyright o autoría de terceros, y el crédito dice
 * «NASA» (o el fotógrafo / centro). Útil para espacio, Tierra vista desde arriba, clima, ciencia, aviación.
 */
const API = 'https://images-api.nasa.gov/search';

interface NasaLink {
  href: string;
  rel: string;
  render?: string;
  width?: number;
  height?: number;
  size?: number;
}
interface NasaItem {
  data: Array<{ nasa_id: string; title?: string; description?: string; description_508?: string; keywords?: string[]; photographer?: string; secondary_creator?: string; center?: string; media_type: string }>;
  links?: NasaLink[];
}

const THIRD_PARTY = /©|copyright|courtesy of (?!nasa)|getty|associated press|\bap photo|reuters|shutterstock/i;

/** Términos para los que la NASA tiene material pertinente (se consulta solo entonces). */
export const NASA_TOPICS = /\b(space|outer space|planet|planets|earth from|globe|moon|lunar|mars|solar|galaxy|nebula|universe|cosmos|astronaut|rocket|launch|satellite|orbit|space station|telescope|aerial|hurricane|storm|aurora|night lights|city lights|wildfire|volcano|glacier|ocean from|climate|weather|aircraft|airplane|jet|laboratory)\b/i;

export function mapNasaItem(it: NasaItem): StockAsset | null {
  const d = it.data[0];
  if (!d || d.media_type !== 'image') return null;
  const text = `${d.description ?? ''} ${d.photographer ?? ''} ${d.secondary_creator ?? ''}`;
  if (THIRD_PARTY.test(text)) return null;
  const links = (it.links ?? []).filter((l) => l.render === 'image' && l.width && l.height);
  // Archivos de trabajo: «large» (≈1920) y «medium»; el original (hasta 8 K, decenas de MB) solo si no hay otro
  const files = links
    .filter((l) => /~(large|medium|orig)\.(jpe?g|png)$/i.test(l.href))
    .map((l) => ({ url: l.href, width: l.width!, height: l.height!, size: l.size }))
    .filter((f) => !/~orig\./i.test(f.url) || !links.some((l) => /~large\./i.test(l.href)));
  if (!files.length) return null;
  const best = files.reduce((a, b) => (b.width > a.width ? b : a));
  const canonical = links.find((l) => l.rel === 'canonical') ?? best;
  const preview = links.find((l) => l.rel === 'preview')?.href ?? links.find((l) => /~small\./.test(l.href))?.href;
  const tags = (d.keywords ?? []).map((k) => k.toLowerCase().trim()).filter((k, i, all) => k && k.length <= 40 && all.indexOf(k) === i).slice(0, 14);
  const author = (d.photographer ?? d.secondary_creator ?? '').trim() || (d.center ? `NASA ${d.center}` : 'NASA');
  return {
    provider: 'nasa',
    id: d.nasa_id,
    kind: 'photo',
    width: canonical.width ?? best.width,
    height: canonical.height ?? best.height,
    description: [/^[a-z]{2,6}\d/i.test(d.title ?? '') ? '' : (d.title ?? ''), d.description_508 || (d.description ?? '').slice(0, 220), ...tags].filter(Boolean).join(', ').slice(0, 400),
    author: /nasa/i.test(author) ? author : `${author} / NASA`,
    pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
    files,
    license: 'Dominio público (NASA; sin respaldo implícito) — https://www.nasa.gov/nasa-brand-center/images-and-media/',
    preview,
    tags,
  };
}

export class NasaProvider implements StockProvider {
  readonly name = 'nasa';
  readonly available = true;
  constructor(private readonly fetchImpl?: typeof fetch) {}

  async searchVideos(): Promise<StockAsset[]> {
    return [];
  }

  async searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]> {
    const p = new URLSearchParams({ q: query.slice(0, 120), media_type: 'image', page_size: String(Math.min(40, Math.max(opts.perPage, 20))) });
    const url = `${API}?${p}`;
    const data = await cachedGetJson<{ collection?: { items?: NasaItem[] } }>({ url, cacheKey: `nasa:${url}`, ttlHours: 24, providerLabel: 'NASA', fetchImpl: this.fetchImpl });
    const min = opts.minWidth ?? 1280;
    const want = opts.orientation;
    return (data.collection?.items ?? [])
      .map(mapNasaItem)
      .filter((a): a is StockAsset => !!a && a.width >= min && (want === 'square' || (want === 'landscape' ? a.width >= a.height : a.height > a.width)));
  }
}
