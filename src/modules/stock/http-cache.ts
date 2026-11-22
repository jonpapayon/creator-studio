import { getDb, nowIso } from '../database/db';
import { StockUnavailableError } from './provider';

/**
 * GET JSON con caché en SQLite (las condiciones de Pixabay exigen cachear 24 h;
 * también reduce solicitudes a cualquier proveedor). `cacheKey` nunca debe contener la API key.
 */
export async function cachedGetJson<T>(opts: {
  url: string;
  cacheKey: string;
  ttlHours: number;
  providerLabel: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}): Promise<T> {
  const db = getDb();
  const cached = db.prepare('SELECT response, fetched_at FROM search_cache WHERE key = ?').get(opts.cacheKey) as
    | { response: string; fetched_at: string }
    | undefined;
  if (cached && Date.now() - Date.parse(cached.fetched_at) < opts.ttlHours * 3600_000) return JSON.parse(cached.response) as T;
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(opts.url, { headers: opts.headers, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new StockUnavailableError(`Sin conexión con ${opts.providerLabel}: ${(e as Error).message}`);
  }
  if (res.status === 401 || res.status === 403) throw new StockUnavailableError(`API key de ${opts.providerLabel} inválida`);
  if (res.status === 429) throw new StockUnavailableError(`Límite de solicitudes de ${opts.providerLabel} alcanzado; se reintentará más tarde`);
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 160);
    // Pixabay responde 400 "[ERROR 400] Invalid or missing API key" ante una clave errónea
    if (res.status === 400 && /key/i.test(body)) throw new StockUnavailableError(`API key de ${opts.providerLabel} inválida`);
    throw new Error(`${opts.providerLabel} respondió ${res.status}: ${body}`);
  }
  const text = await res.text();
  db.prepare('INSERT OR REPLACE INTO search_cache (key, response, fetched_at) VALUES (?, ?, ?)').run(opts.cacheKey, text, nowIso());
  return JSON.parse(text) as T;
}
