import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PATHS } from '../../shared/paths';
import type { StageContext } from '../../shared/events';
import { getDb, nowIso } from '../database/db';
import type { BRollCandidate } from '../editorial/analyze';
import { CONCEPTS, type Concept } from '../editorial/lexicon';
import type { StockAsset, StockFile, StockProvider } from './provider';
import { StockUnavailableError } from './provider';
import { evaluateAsset, termMatches } from './relevance';

export interface SelectedAsset {
  provider: string;
  assetId: string;
  kind: 'video' | 'photo';
  /** Ruta absoluta en la caché local. */
  localPath: string;
  width: number;
  height: number;
  duration?: number;
  layout: 'full' | 'card';
  description: string;
  author: string;
  authorUrl?: string;
  pageUrl: string;
  downloadUrl: string;
  license: string;
  reason: string;
}

export interface StockPlanEntry {
  conceptId: string;
  query: string;
  momentIndex: number;
  wordStart: number;
  asset: SelectedAsset | null;
  rejected: Array<{ id: string; reason: string }>;
  note?: string;
}

export interface StockPlan {
  provider: string;
  online: boolean;
  entries: StockPlanEntry[];
  limitations: string[];
}

/** Usos del recurso en OTROS proyectos (reprocesar el mismo proyecto no lo penaliza). */
function usageCount(provider: string, id: string, projectId: string | undefined): number {
  const r = getDb().prepare('SELECT COUNT(*) AS n FROM stock_usage WHERE provider = ? AND asset_id = ? AND project_id != ?').get(provider, id, projectId ?? '') as { n: number };
  return r.n;
}

export async function download(url: string, dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body) throw new Error(`Descarga fallida (${res.status})`);
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
}

function registerAsset(a: StockAsset, file: StockFile, localPath: string): void {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO stock_assets (provider, asset_id, kind, author, author_url, source_url, download_url, local_path, width, height, duration, description, license, downloaded_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(a.provider, a.id, a.kind, a.author, a.authorUrl ?? null, a.pageUrl, file.url, localPath, file.width, file.height, a.duration ?? null, a.description, a.license, nowIso());
}

export function recordUsage(projectId: string, assets: Array<{ provider: string; assetId: string; concept: string }>): void {
  const db = getDb();
  db.prepare('DELETE FROM stock_usage WHERE project_id = ?').run(projectId);
  const st = db.prepare('INSERT OR IGNORE INTO stock_usage (provider, asset_id, project_id, concept, used_at) VALUES (?,?,?,?,?)');
  for (const a of assets) st.run(a.provider, a.assetId, projectId, a.concept, nowIso());
}

/** Busca en la caché local recursos ya descargados que muestren el concepto (modo sin conexión). */
function findLocal(concept: Concept, exclude: Set<string>): SelectedAsset | null {
  const rows = getDb().prepare('SELECT * FROM stock_assets WHERE local_path IS NOT NULL').all() as Array<Record<string, unknown>>;
  for (const r of rows) {
    const key = `${r.provider}:${r.asset_id}`;
    if (exclude.has(key) || !fs.existsSync(String(r.local_path))) continue;
    if (termMatches(String(r.description ?? ''), concept.terms).length === 0) continue;
    const w = Number(r.width);
    const h = Number(r.height);
    return {
      provider: String(r.provider),
      assetId: String(r.asset_id),
      kind: r.kind as 'video' | 'photo',
      localPath: String(r.local_path),
      width: w,
      height: h,
      duration: r.duration == null ? undefined : Number(r.duration),
      layout: r.kind === 'video' && h > w && w >= 1060 ? 'full' : 'card',
      description: String(r.description ?? ''),
      author: String(r.author),
      authorUrl: r.author_url ? String(r.author_url) : undefined,
      pageUrl: String(r.source_url),
      downloadUrl: String(r.download_url),
      license: String(r.license),
      reason: 'recurso en caché local (sin conexión)',
    };
  }
  return null;
}

/**
 * Para cada candidato: busca (vertical primero), evalúa pertinencia y calidad,
 * descarga el mejor y lo registra. Un recurso no se repite dentro del mismo video.
 */
export async function planStock(params: {
  candidates: BRollCandidate[];
  provider: StockProvider;
  maxConcepts: number;
  minDuration: number;
  blocklist: string[];
  output: { width: number; height: number };
  preferVideo: boolean;
  ctx: StageContext;
  /** Carpeta de caché (por defecto cache/stock). */
  cacheDir?: string;
  projectId?: string;
}): Promise<StockPlan> {
  const { provider, ctx } = params;
  const limitations: string[] = [];
  let online = provider.available;
  if (!provider.available) limitations.push(`${provider.name.toUpperCase()}_API_KEY no configurada: solo se usan recursos locales en caché.`);

  // Mejor candidato por concepto (un concepto se busca una vez por video), máximo N conceptos.
  const byConcept = new Map<string, BRollCandidate>();
  for (const c of [...params.candidates].sort((a, b) => b.score - a.score)) {
    if (!byConcept.has(c.concept.id) && c.available >= 1.2) byConcept.set(c.concept.id, c);
  }
  const chosen = [...byConcept.values()].slice(0, params.maxConcepts).sort((a, b) => a.word.start - b.word.start);
  const used = new Set<string>();
  const entries: StockPlanEntry[] = [];

  for (const [i, cand] of chosen.entries()) {
    ctx.progress(i / Math.max(1, chosen.length), `Buscando "${cand.concept.query}" (${cand.concept.id})`);
    const entry: StockPlanEntry = { conceptId: cand.concept.id, query: cand.concept.query, momentIndex: cand.momentIndex, wordStart: cand.word.start, asset: null, rejected: [] };
    let pool: StockAsset[] = [];
    if (online) {
      try {
        const opts = { orientation: 'portrait' as const, perPage: 15 };
        const videos = params.preferVideo ? await provider.searchVideos(cand.concept.query, opts) : [];
        pool = [...videos];
        if (videos.length < 3) pool.push(...(await provider.searchPhotos(cand.concept.query, opts)));
      } catch (e) {
        if (e instanceof StockUnavailableError) {
          online = false;
          limitations.push(e.message);
          ctx.warn(`Stock: ${e.message}. Se continúa con recursos locales.`);
        } else {
          entry.note = `Error de búsqueda: ${(e as Error).message}`;
          ctx.warn(entry.note);
        }
      }
    }
    let best: { asset: StockAsset; file: StockFile; layout: 'full' | 'card'; score: number; reason: string } | null = null;
    for (const a of pool) {
      const key = `${a.provider}:${a.id}`;
      if (used.has(key)) {
        entry.rejected.push({ id: a.id, reason: 'ya usado en este video' });
        continue;
      }
      const ev = evaluateAsset(a, cand.concept, {
        minDuration: params.minDuration,
        blocklist: params.blocklist,
        usedBefore: usageCount(a.provider, a.id, params.projectId),
        output: params.output,
      });
      if (!ev.accepted || !ev.file) {
        if (entry.rejected.length < 25) entry.rejected.push({ id: a.id, reason: ev.reason });
        continue;
      }
      if (!best || ev.score > best.score) best = { asset: a, file: ev.file, layout: ev.layout, score: ev.score, reason: ev.reason };
    }
    if (best) {
      const ext = best.asset.kind === 'video' ? 'mp4' : best.file.url.match(/\.(png|jpe?g|webp)/i)?.[1]?.toLowerCase() ?? 'jpg';
      const dest = path.join(params.cacheDir ?? PATHS.stockCache, best.asset.provider, `${best.asset.kind}-${best.asset.id}-${best.file.width}x${best.file.height}.${ext}`);
      try {
        if (!fs.existsSync(dest)) {
          ctx.info(`Descargando ${best.asset.kind} ${best.asset.id} de ${best.asset.author} (${best.file.width}x${best.file.height})`);
          await download(best.file.url, dest);
        }
        registerAsset(best.asset, best.file, dest);
        used.add(`${best.asset.provider}:${best.asset.id}`);
        entry.asset = {
          provider: best.asset.provider,
          assetId: best.asset.id,
          kind: best.asset.kind,
          localPath: dest,
          width: best.file.width,
          height: best.file.height,
          duration: best.asset.duration,
          layout: best.layout,
          description: best.asset.description,
          author: best.asset.author,
          authorUrl: best.asset.authorUrl,
          pageUrl: best.asset.pageUrl,
          downloadUrl: best.file.url,
          license: best.asset.license,
          reason: best.reason,
        };
      } catch (e) {
        entry.note = `No se pudo descargar: ${(e as Error).message}`;
        ctx.warn(entry.note);
      }
    }
    if (!entry.asset) {
      const local = findLocal(cand.concept, used);
      if (local) {
        used.add(`${local.provider}:${local.assetId}`);
        entry.asset = local;
      } else if (!entry.note) {
        entry.note = 'Sin recurso pertinente: se mantiene el presentador o un tratamiento tipográfico.';
      }
    }
    entries.push(entry);
  }
  ctx.progress(1, `${entries.filter((e) => e.asset).length}/${entries.length} conceptos con recurso`);
  return { provider: provider.name, online, entries, limitations: [...new Set(limitations)] };
}

export { CONCEPTS };
