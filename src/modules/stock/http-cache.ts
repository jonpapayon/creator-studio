import { getDb, nowIso } from '../database/db';
import { StockUnavailableError } from './provider';

/**
 * Ritmo de peticiones por proveedor: Pixabay permite 100 por 60 s y pide no automatizar en masa;
 * nos quedamos en 60 por minuto y, si el proveedor avisa de que quedan pocas, esperamos a que se renueve.
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const sent = new Map<string, number[]>();
const pausedUntil = new Map<string, number>();
const inflight = new Map<string, Promise<unknown>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pace(label: string): Promise<void> {
  for (;;) {
    const now = Date.now();
    const pause = (pausedUntil.get(label) ?? 0) - now;
    if (pause > 0) {
      await sleep(pause);
      continue;
    }
    const recent = (sent.get(label) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length < MAX_PER_WINDOW) {
      recent.push(now);
      sent.set(label, recent);
      return;
    }
    await sleep(WINDOW_MS - (now - recent[0]!) + 50);
  }
}

/** Lee las cabeceras X-RateLimit-* y pausa el proveedor si casi no quedan peticiones. Devuelve los segundos hasta la renovación. */
function readRateLimit(label: string, res: Response): number | null {
  const reset = Number(res.headers.get('x-ratelimit-reset') ?? res.headers.get('retry-after'));
  const remaining = Number(res.headers.get('x-ratelimit-remaining'));
  if (!Number.isFinite(reset) || reset <= 0) return null;
  if (Number.isFinite(remaining) && remaining <= 2) pausedUntil.set(label, Date.now() + reset * 1000 + 100);
  return reset;
}

/**
 * GET JSON con caché en SQLite (las condiciones de Pixabay exigen cachear 24 h;
 * también reduce solicitudes a cualquier proveedor). `cacheKey` nunca debe contener la API key.
 */
export async function cachedGetJson<T>(opts: Parameters<typeof cachedGetText>[0]): Promise<T> {
  return JSON.parse(await cachedGetText(opts)) as T;
}

/** GET de texto (JSON, CSV…) con la misma caché, ritmo y manejo de errores. */
export async function cachedGetText(opts: {
  url: string;
  cacheKey: string;
  ttlHours: number;
  providerLabel: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const db = getDb();
  const cached = db.prepare('SELECT response, fetched_at FROM search_cache WHERE key = ?').get(opts.cacheKey) as
    | { response: string; fetched_at: string }
    | undefined;
  if (cached && Date.now() - Date.parse(cached.fetched_at) < opts.ttlHours * 3600_000) return cached.response;
  // La misma búsqueda pedida a la vez (varias escenas, la interfaz) comparte una sola petición
  const pending = inflight.get(opts.cacheKey);
  if (pending) return pending as Promise<string>;
  const p = fetchAndStore(opts).finally(() => inflight.delete(opts.cacheKey));
  inflight.set(opts.cacheKey, p);
  return p;
}

async function fetchAndStore(opts: Parameters<typeof cachedGetText>[0]): Promise<string> {
  const db = getDb();
  const call = async () => {
    await pace(opts.providerLabel);
    try {
      return await (opts.fetchImpl ?? fetch)(opts.url, { headers: opts.headers, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new StockUnavailableError(`Sin conexión con ${opts.providerLabel}: ${(e as Error).message}`);
    }
  };
  let res = await call();
  let reset = readRateLimit(opts.providerLabel, res);
  // 429 con aviso de renovación corta: se espera y se reintenta una vez en lugar de abandonar el resto de búsquedas
  if (res.status === 429 && reset != null && reset <= 65) {
    pausedUntil.set(opts.providerLabel, Date.now() + reset * 1000 + 100);
    res = await call();
    reset = readRateLimit(opts.providerLabel, res);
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
  return text;
}
