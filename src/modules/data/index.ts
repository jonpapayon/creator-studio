import fs from 'node:fs';
import path from 'node:path';
import ISO2 from '../../shared/iso3-to-iso2.json';
import type { DataRef, Scene, SceneData } from '../../shared/storyboard';
import { cachedGetText } from '../stock/http-cache';

/**
 * Datos abiertos para las escenas: Our World in Data (CC BY 4.0) y Banco Mundial (CC BY 4.0, API v2 sin clave).
 * Cada escena con visual.data se resuelve una vez y se guarda en data.json del proyecto (con su huella):
 * los renders son reproducibles y no dependen de la red mientras la referencia no cambie.
 * Sin datos no hay gráfico: un fallo se informa como error, nunca se sustituye por cifras inventadas.
 */
export class DataError extends Error {}

const AGGREGATES: Record<string, { es: string; en: string }> = {
  OWID_WRL: { es: 'Mundo', en: 'World' },
  WLD: { es: 'Mundo', en: 'World' },
  LCN: { es: 'América Latina y el Caribe', en: 'Latin America & Caribbean' },
  EUU: { es: 'Unión Europea', en: 'European Union' },
};

/** Nombre del país en el idioma del video (Intl), o el del proveedor si no es un país. */
export function entityName(code: string, fallback: string, lang: 'es' | 'en'): string {
  const agg = AGGREGATES[code];
  if (agg) return agg[lang];
  const a2 = (ISO2 as Record<string, string>)[code];
  if (!a2) return fallback;
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(a2) ?? fallback;
  } catch {
    return fallback;
  }
}

const inRange = (ref: DataRef) => (x: number) => (ref.from == null || x >= ref.from) && (ref.to == null || x <= ref.to);

/** CSV sencillo (OWID no usa comillas en los campos numéricos; los nombres pueden llevarlas). */
export function parseCsv(text: string): string[][] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const out: string[] = [];
      let cur = '';
      let q = false;
      for (const ch of line) {
        if (ch === '"') q = !q;
        else if (ch === ',' && !q) {
          out.push(cur);
          cur = '';
        } else cur += ch;
      }
      out.push(cur);
      return out;
    });
}

interface OwidMeta {
  chart?: { title?: string; citation?: string; originalChartUrl?: string };
  columns?: Record<string, { titleShort?: string; unit?: string; shortUnit?: string; citationShort?: string }>;
}

export async function fetchOwid(ref: DataRef, lang: 'es' | 'en', fetchImpl?: typeof fetch): Promise<SceneData> {
  const slug = ref.indicator.replace(/^https?:\/\/ourworldindata\.org\/grapher\//, '').replace(/[?#].*$/, '');
  if (!/^[a-z0-9-]+$/.test(slug)) throw new DataError(`Indicador de OWID no válido: «${ref.indicator}» (usa el slug del gráfico, p. ej. life-expectancy)`);
  const base = `https://ourworldindata.org/grapher/${slug}`;
  const q = `csvType=filtered&useColumnShortNames=true&country=${ref.entities.map(encodeURIComponent).join('~')}`;
  const get = (url: string) => cachedGetText({ url, cacheKey: `owid:${url}`, ttlHours: 24, providerLabel: 'Our World in Data', fetchImpl });
  let csv: string;
  let meta: OwidMeta;
  try {
    [csv, meta] = await Promise.all([get(`${base}.csv?${q}`), get(`${base}.metadata.json`).then((t) => JSON.parse(t) as OwidMeta)]);
  } catch (e) {
    throw new DataError(`Our World in Data: no se pudo obtener «${slug}» (${(e as Error).message}). Comprueba el slug en ourworldindata.org/grapher/${slug}`);
  }
  const rows = parseCsv(csv);
  const head = rows[0] ?? [];
  const ci = { entity: head.indexOf('entity'), code: head.indexOf('code'), year: head.indexOf('year') };
  const valueCol = head.findIndex((h, i) => i > ci.year && !['entity', 'code', 'year'].includes(h));
  if (ci.year < 0 || valueCol < 0) throw new DataError(`Our World in Data: formato inesperado en «${slug}»`);
  const keep = inRange(ref);
  const series = ref.entities.map((code) => {
    const mine = rows.slice(1).filter((r) => r[ci.code] === code || r[ci.entity] === code);
    const points = mine.map((r) => ({ x: Number(r[ci.year]), y: Number(r[valueCol]) })).filter((pt) => Number.isFinite(pt.x) && r(pt.y) && keep(pt.x));
    return { code, name: entityName(code, mine[0]?.[ci.entity] ?? code, lang), points };
  });
  const col = meta.columns?.[head[valueCol]!] ?? Object.values(meta.columns ?? {})[0];
  // Solo las fuentes, sin la coletilla de procesado («– with major processing by Our World in Data»)
  const citation = (col?.citationShort ?? meta.chart?.citation ?? '').split(/\s+[–—-]\s+/)[0]!.trim();
  return {
    provider: 'owid',
    indicator: slug,
    title: col?.titleShort ?? meta.chart?.title ?? slug,
    unit: normalizeUnit(col?.shortUnit || col?.unit, col?.titleShort ?? meta.chart?.title ?? '', lang),
    series,
    source: shorten(`Our World in Data${citation ? ` · ${citation}` : ''}`),
    sourceUrl: meta.chart?.originalChartUrl ?? base,
    license: 'CC BY 4.0',
    retrievedAt: new Date().toISOString(),
  };
  function r(y: number) {
    return Number.isFinite(y);
  }
}

interface WbRow {
  country: { id: string; value: string };
  countryiso3code: string;
  date: string;
  value: number | null;
  indicator: { id: string; value: string };
}

export async function fetchWorldBank(ref: DataRef, lang: 'es' | 'en', fetchImpl?: typeof fetch): Promise<SceneData> {
  const code = ref.indicator.trim();
  if (!/^[A-Za-z0-9._]+$/.test(code)) throw new DataError(`Indicador del Banco Mundial no válido: «${code}» (p. ej. NY.GDP.PCAP.CD)`);
  const date = ref.from || ref.to ? `&date=${ref.from ?? 1960}:${ref.to ?? new Date().getFullYear()}` : '';
  const url = `https://api.worldbank.org/v2/country/${ref.entities.join(';')}/indicator/${code}?format=json&per_page=2000${date}`;
  const metaUrl = `https://api.worldbank.org/v2/indicator/${code}?format=json`;
  const get = (u: string) => cachedGetText({ url: u, cacheKey: `worldbank:${u}`, ttlHours: 24, providerLabel: 'World Bank', fetchImpl });
  let data: unknown;
  let meta: unknown;
  try {
    [data, meta] = await Promise.all([get(url).then(JSON.parse), get(metaUrl).then(JSON.parse)]);
  } catch (e) {
    throw new DataError(`Banco Mundial: no se pudo obtener «${code}» (${(e as Error).message})`);
  }
  const rows = (Array.isArray(data) && Array.isArray(data[1]) ? data[1] : null) as WbRow[] | null;
  if (!rows) throw new DataError(`Banco Mundial: «${code}» no devolvió datos (${JSON.stringify(Array.isArray(data) ? data[0] : data).slice(0, 160)})`);
  const info = (Array.isArray(meta) && Array.isArray(meta[1]) ? meta[1][0] : null) as { name?: string; unit?: string; source?: { value?: string } } | null;
  const keep = inRange(ref);
  const series = ref.entities.map((e) => {
    const mine = rows.filter((r) => r.countryiso3code === e || r.country.id === e);
    const points = mine
      .filter((r) => r.value != null)
      .map((r) => ({ x: Number(r.date), y: r.value! }))
      .filter((pt) => Number.isFinite(pt.x) && keep(pt.x))
      .sort((a, b) => a.x - b.x);
    return { code: e, name: entityName(e, mine[0]?.country.value ?? e, lang), points };
  });
  return {
    provider: 'worldbank',
    indicator: code,
    title: info?.name ?? rows[0]?.indicator.value ?? code,
    unit: normalizeUnit(info?.unit, info?.name ?? rows[0]?.indicator.value ?? '', lang),
    series,
    source: shorten(`${lang === 'es' ? 'Banco Mundial' : 'World Bank'}${info?.source?.value ? ` (${info.source.value})` : ''}`),
    sourceUrl: `https://data.worldbank.org/indicator/${code}`,
    license: 'CC BY 4.0',
    retrievedAt: new Date().toISOString(),
  };
}

const UNITS_ES: Record<string, string> = { years: 'años', year: 'años', people: 'personas', persons: 'personas', tonnes: 't', kilograms: 'kg', hours: 'h', days: 'días' };

/** Unidad corta en el idioma del video; el «%» del Banco Mundial viene en el título («… (% of population)»). */
export function normalizeUnit(unit: string | null | undefined, title: string, lang: 'es' | 'en'): string | null {
  const u = (unit ?? '').trim();
  if (!u) return /\(%|%\)|percent/i.test(title) ? '%' : null;
  if (/^%|percent/i.test(u)) return '%';
  return lang === 'es' ? (UNITS_ES[u.toLowerCase()] ?? u) : u;
}

function shorten(s: string, n = 110): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

interface StoredData {
  sceneId: string;
  ref: string;
  data: SceneData;
}

/**
 * Resuelve los datos de las escenas que los piden. Reutiliza data.json si la referencia no cambió.
 * Lanza DataError si un line-chart o map se queda sin datos (no hay gráfico posible sin ellos).
 */
export async function resolveSceneData(params: {
  projectDir: string;
  scenes: Scene[];
  lang: 'es' | 'en';
  warn: (m: string) => void;
  refresh?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<Map<string, SceneData>> {
  const file = path.join(params.projectDir, 'data.json');
  const stored: StoredData[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const out = new Map<string, SceneData>();
  const keep: StoredData[] = [];
  for (const s of params.scenes) {
    const ref = s.visual.data;
    if (!ref) continue;
    const key = JSON.stringify(ref);
    const prev = !params.refresh && stored.find((x) => x.sceneId === s.id && x.ref === key);
    let data: SceneData | null = prev ? prev.data : null;
    if (!data) {
      try {
        data = ref.provider === 'owid' ? await fetchOwid(ref, params.lang, params.fetchImpl) : await fetchWorldBank(ref, params.lang, params.fetchImpl);
      } catch (e) {
        const msg = `Escena ${s.id}: ${(e as Error).message}`;
        if (s.composition === 'line-chart' || s.composition === 'map') throw new DataError(msg);
        params.warn(`${msg}. Se usan los valores escritos en el storyboard.`);
        continue;
      }
    }
    const empty = data.series.filter((x) => !x.points.length).map((x) => x.code);
    if (empty.length === data.series.length) {
      const msg = `Escena ${s.id}: «${data.indicator}» no tiene valores para ${ref.entities.join(', ')}${ref.from || ref.to ? ` en ${ref.from ?? '…'}–${ref.to ?? '…'}` : ''}.`;
      if (s.composition === 'line-chart' || s.composition === 'map') throw new DataError(msg);
      params.warn(msg);
      continue;
    }
    if (empty.length) params.warn(`Escena ${s.id}: sin valores para ${empty.join(', ')} en «${data.indicator}»; se omiten.`);
    data = { ...data, series: data.series.filter((x) => x.points.length) };
    out.set(s.id, data);
    keep.push({ sceneId: s.id, ref: key, data });
  }
  if (keep.length || fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(keep, null, 2));
  return out;
}

/**
 * bar-chart y counter con datos: las cifras de la escena (en la línea de tiempo, no en el storyboard) pasan a ser
 * el último valor de cada serie, con su fuente. Los rótulos del storyboard se respetan si los hay.
 */
export function applySceneData(scene: Scene, data: SceneData): Scene {
  const v = scene.visual;
  const year = Math.max(...data.series.map((x) => latest(x.points)?.x ?? 0));
  const source = `${data.source} · ${year}`;
  if (scene.composition === 'bar-chart') {
    const series = data.series.slice(0, 6);
    return { ...scene, visual: { ...v, items: series.map((x) => x.name.slice(0, 56)), series: series.map((x) => round(latest(x.points)!.y)), source: source.slice(0, 80) } };
  }
  if (scene.composition === 'counter' || scene.composition === 'progress') {
    const first = latest(data.series[0]!.points)!;
    return { ...scene, visual: { ...v, value: round(first.y), source: source.slice(0, 80) } };
  }
  return { ...scene, visual: { ...v, source: v.source ?? data.source.slice(0, 80) } };
}

const round = (y: number) => (Math.abs(y) >= 100 ? Math.round(y) : Math.round(y * 10) / 10);

/** Último valor de una serie (año y cifra). */
export function latest(points: Array<{ x: number; y: number }>): { x: number; y: number } | null {
  return points.length ? points.reduce((a, b) => (b.x > a.x ? b : a)) : null;
}
