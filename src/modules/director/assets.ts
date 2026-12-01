import fs from 'node:fs';
import path from 'node:path';
import type { Credit } from '../../shared/schemas';
import type { Scene, VideoFormat } from '../../shared/storyboard';
import { download, recordUsage } from '../stock/engine';
import { createStockProvider, PROVIDER_LABEL } from '../stock/factory';
import type { StockAsset } from '../stock/provider';
import { termMatches } from '../stock/relevance';

/**
 * Asset Manager — resuelve los recursos visuales que piden las escenas.
 * Reutiliza los proveedores de stock existentes (Pixabay/Pexels) y su regla de pertinencia:
 * una foto solo se usa si su descripción contiene alguno de los términos buscados.
 * Si no hay recurso pertinente, la escena se compone sin foto (nunca con una imagen arbitraria).
 */
export interface SceneAsset {
  sceneId: string;
  /** Búsqueda que produjo el recurso (si cambia, se busca de nuevo). */
  query: string;
  file: string; // relativo al directorio del proyecto
  credit: Credit;
}

/** Dimensiones de un JPEG o PNG leyendo solo la cabecera (sin dependencias). */
export function imageSize(file: string): { width: number; height: number } | null {
  let buf: Buffer;
  try {
    const fd = fs.openSync(file, 'r');
    buf = Buffer.alloc(256 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    buf = buf.subarray(0, n);
  } catch {
    return null;
  }
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1]!;
    // SOF0..SOF15 salvo DHT (C4), JPG (C8) y DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'in', 'on', 'for', 'to', 'at', 'close', 'up', 'closeup', 'photo', 'image']);

/**
 * Ordena los resultados por pertinencia ponderando cada término por lo que discrimina dentro de la búsqueda:
 * un término presente en casi todos los resultados ("coffee" al buscar "coffee beans drying patio") no informa.
 * Se exige al menos un término discriminante (o todos, si la búsqueda tiene un solo término): así no se acepta
 * una foto de café tostado para "patio de secado".
 */
export function rankRelevant<T extends { description: string }>(results: T[], terms: string[]): Array<{ a: T; score: number }> {
  if (!results.length || !terms.length) return [];
  const hits = results.map((a) => new Set(termMatches(a.description, terms)));
  const df = new Map(terms.map((t) => [t, hits.filter((h) => h.has(t)).length]));
  const common = (t: string) => results.length >= 4 && df.get(t)! / results.length > 0.6;
  return results
    .map((a, i) => {
      const h = [...hits[i]!];
      const specific = h.filter((t) => !common(t));
      const score = h.reduce((acc, t) => acc + Math.log(1 + results.length / df.get(t)!), 0);
      const ok = terms.length === 1 ? h.length > 0 : specific.length > 0;
      return { a, score: ok ? score : 0 };
    })
    .filter((c) => c.score > 0)
    .sort((x, y) => y.score - x.score);
}

export async function resolveAssets(params: {
  projectId: string;
  projectDir: string;
  scenes: Scene[];
  format: VideoFormat;
  warn: (m: string) => void;
  /** Recursos ya resueltos en ejecuciones anteriores: se reutilizan si la búsqueda no cambió. */
  previous?: SceneAsset[];
}): Promise<SceneAsset[]> {
  const all = params.scenes.filter((s) => (s.composition === 'photo-focus' || s.composition === 'collage' || s.composition === 'canvas') && s.visual.assetQuery);
  const reused: SceneAsset[] = [];
  const wanted = all.filter((s) => {
    const prev = params.previous?.find((a) => a.sceneId === s.id && a.query === s.visual.assetQuery && fs.existsSync(path.join(params.projectDir, a.file)));
    if (prev) reused.push(prev);
    return !prev;
  });
  if (!wanted.length) return reused;
  const provider = createStockProvider();
  if (!provider.available) {
    params.warn(`Sin clave de ${PROVIDER_LABEL[provider.name] ?? provider.name}: las escenas con foto se componen sin imagen.`);
    return reused;
  }
  const orientation = params.format === '16:9' ? 'landscape' : params.format === '1:1' ? 'square' : 'portrait';
  const used = new Set<string>(reused.map((a) => `${a.credit.provider}:${a.credit.assetId}`));
  const out: SceneAsset[] = [];
  for (const scene of wanted) {
    const query = scene.visual.assetQuery!;
    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
    try {
      let results: StockAsset[] = await provider.searchPhotos(query, { orientation, perPage: 15 });
      if (!results.length && orientation !== 'landscape') results = await provider.searchPhotos(query, { orientation: 'landscape', perPage: 15 });
      const ranked = rankRelevant(
        results.filter((a) => !used.has(`${a.provider}:${a.id}`)),
        terms,
      );
      const pick = ranked
        .map((c) => ({ ...c, file: [...c.a.files].filter((f) => f.width >= 900).sort((x, y) => x.width - y.width)[0] }))
        .find((c) => c.file);
      if (!pick) {
        params.warn(`Sin foto pertinente para "${query}" (${scene.id}); se compone sin imagen.`);
        continue;
      }
      const ext = path.extname(new URL(pick.file!.url).pathname) || '.jpg';
      const rel = path.join('assets', `${pick.a.provider}-${pick.a.id}${ext}`);
      const abs = path.join(params.projectDir, rel);
      if (!fs.existsSync(abs)) await download(pick.file!.url, abs);
      used.add(`${pick.a.provider}:${pick.a.id}`);
      out.push({
        sceneId: scene.id,
        query,
        file: rel,
        credit: { provider: pick.a.provider, assetId: pick.a.id, kind: 'photo', author: pick.a.author, authorUrl: pick.a.authorUrl, sourceUrl: pick.a.pageUrl, license: pick.a.license },
      });
    } catch (e) {
      params.warn(`Búsqueda de foto fallida para "${query}": ${(e as Error).message}`);
    }
  }
  if (out.length) recordUsage(params.projectId, out.map((o) => ({ provider: o.credit.provider, assetId: o.credit.assetId, concept: o.sceneId })));
  return [...reused, ...out];
}
