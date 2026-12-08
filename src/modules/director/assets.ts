import { spawnSync } from 'node:child_process';
import { ffmpeg } from '../../shared/exec';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Credit } from '../../shared/schemas';
import type { Scene, Storyboard, VideoFormat } from '../../shared/storyboard';
import { getDb } from '../database/db';
import { download, recordUsage } from '../stock/engine';
import { createStockProvider, extraStockProviders, PROVIDER_LABEL } from '../stock/factory';
import { NASA_TOPICS } from '../stock/nasa';
import type { StockProvider } from '../stock/provider';
import type { StockAsset } from '../stock/provider';
import { StockUnavailableError } from '../stock/provider';
import { assignDiverse, type Candidate, type Judgement, MIN_SCORE, type ScoreParts, type Scored, scoreCandidate } from '../stock/ranking';
import { termMatches } from '../stock/relevance';
import { visualSignals } from '../stock/visual-signals';
import { ClaudeLLM, type CreativeLLM, hasAnthropicCredentials } from './llm';
import { QUERY_FAMILIES, type SceneVisualBrief, visualBriefs } from './visual-brief';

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
  /** Puntuación final (0–10) y motivo de la elección. */
  score?: number;
  why?: string;
  /** Dirección visual de la escena (qué debe verse, fija o en movimiento, literal o metáfora). */
  brief?: Pick<SceneVisualBrief, 'see' | 'need' | 'approach'>;
  /** Alternativas evaluadas (las mejores), para revisar o sustituir la elección. */
  candidates?: AssetCandidateInfo[];
  /** Fijado a mano: nunca se reemplaza automáticamente. */
  locked?: boolean;
  /** Video (clip preparado: recortado, sin audio, 30 fps). Ausente = foto. */
  kind?: 'photo' | 'video';
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface AssetCandidateInfo {
  provider: string;
  id: string;
  preview?: string;
  pageUrl: string;
  author: string;
  width: number;
  height: number;
  family: string;
  query: string;
  score: number;
  parts: ScoreParts;
  why: string;
  rejected?: string;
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

/** Escenas que piden una foto de stock. */
export function scenesNeedingAssets(scenes: Scene[]): Scene[] {
  return scenes.filter((s) => (s.composition === 'photo-focus' || s.composition === 'collage' || s.composition === 'canvas' || s.layers.some((l) => l.type === 'image')) && s.visual.assetQuery);
}

/** Proporción (ancho/alto) del hueco de la foto: la capa image si la hay; si no, la tarjeta horizontal de photo-focus/collage. */
function targetAspect(s: Scene, format: VideoFormat): number {
  const img = s.layers.find((l) => l.type === 'image');
  const area = format === '16:9' ? { w: 1700, h: 760 } : format === '1:1' ? { w: 920, h: 700 } : { w: 920, h: 1300 };
  return img ? (img.w * area.w) / (img.h * area.h) : 1.4;
}

const JudgeSchema = z.object({
  items: z.array(z.object({ key: z.string(), relevance: z.number(), composition: z.number(), reject: z.boolean(), note: z.string() })),
});

const JUDGE_SYSTEM = `You are a picture editor reviewing stock-photo candidates for scenes of a vertical explainer video.
For each labelled image score:
- relevance 0–10: does it show what the scene needs the audience to see (the brief), not merely share keywords? 10 = exactly the right shot, 5 = loosely related, 0 = wrong subject.
- composition 0–10: clear subject, quality, light, room to crop to the given frame, not cluttered.
- reject = true for: visible brand logos or readable text that would compete with the headline, watermarks, illustrations/3D renders when a photo is needed, a recognisable person used for a negative judgement, sensitive or misleading context.
note: at most 8 words in Spanish, the main reason.`;

/** Usos del recurso en otros proyectos (para no repetir siempre las mismas fotos). */
function usedElsewhere(projectId: string) {
  const stmt = getDb().prepare('SELECT COUNT(*) AS n FROM stock_usage WHERE provider = ? AND asset_id = ? AND project_id != ?');
  return (c: Candidate) => Number((stmt.get(c.asset.provider, c.asset.id, projectId) as { n: number }).n);
}

function defaultLLM(): CreativeLLM | null {
  if (process.env.DIRECTOR_LLM?.trim() === 'offline' || !hasAnthropicCredentials()) return null;
  return new ClaudeLLM();
}

/**
 * Asset Manager: para cada escena que pide foto
 *  1. Dirección visual (visual-brief.json): qué debe verse y búsquedas literal / contexto / emoción / metáfora.
 *  2. Búsqueda en el proveedor (con caché de 24 h y ritmo de peticiones) y filtro de pertinencia por etiquetas.
 *  3. Miniaturas → huella perceptual y color; revisión visual opcional con Claude (relevancia, composición, descartes).
 *  4. Puntuación (pertinencia, calidad, composición, encaje) y asignación con variedad en todo el video.
 * Sin candidato que cumpla, la escena se compone sin foto (nunca con una imagen arbitraria).
 * Se reutiliza lo ya elegido si la búsqueda no cambió (o si está fijado), salvo que se pida refrescar la escena.
 */
export async function resolveAssets(params: {
  projectId: string;
  projectDir: string;
  scenes: Scene[];
  format: VideoFormat;
  warn: (m: string) => void;
  info?: (m: string) => void;
  /** Recursos ya resueltos en ejecuciones anteriores: se reutilizan si la búsqueda no cambió. */
  previous?: SceneAsset[];
  storyboard?: Storyboard;
  /** IA para la dirección visual y la revisión (por defecto Claude si hay credenciales; null = solo etiquetas). */
  llm?: CreativeLLM | null;
  /** Revisión visual de miniaturas con la IA (DIRECTOR_ASSET_VISION=off la desactiva). */
  vision?: boolean;
  /** Escenas que se vuelven a elegir aunque su búsqueda no haya cambiado (no afecta a las fijadas). */
  refresh?: string[];
  /** Elección manual por escena (id del recurso entre sus candidatos): se usa y queda fijada. */
  pins?: Record<string, string>;
  /** Fuentes abiertas adicionales (por defecto DIRECTOR_STOCK_EXTRA → Openverse y NASA). */
  extras?: StockProvider[];
}): Promise<SceneAsset[]> {
  const info = params.info ?? (() => {});
  const all = scenesNeedingAssets(params.scenes);
  const reused: SceneAsset[] = [];
  const wanted = all.filter((s) => {
    const prev = params.pins?.[s.id] ? undefined : params.previous?.find((a) => a.sceneId === s.id && fs.existsSync(path.join(params.projectDir, a.file)) && (a.locked || (a.query === s.visual.assetQuery && (a.kind ?? 'photo') === (s.visual.media ?? 'photo') && !params.refresh?.includes(s.id))));
    if (prev) reused.push(prev);
    return !prev;
  });
  if (!wanted.length) return reused;
  const provider = createStockProvider();
  const extras = params.extras ?? extraStockProviders();
  const label = (p: StockProvider) => PROVIDER_LABEL[p.name] ?? p.name;
  if (!provider.available) {
    if (!extras.length) {
      params.warn(`Sin clave de ${label(provider)}: las escenas con foto se componen sin imagen.`);
      return reused;
    }
    params.warn(`Sin clave de ${label(provider)}: se busca solo en ${extras.map(label).join(' y ')}.`);
  }
  const llm = params.llm === undefined ? defaultLLM() : params.llm;
  const vision = (params.vision ?? process.env.DIRECTOR_ASSET_VISION?.trim() !== 'off') && !!llm;

  // 1 · Dirección visual
  let briefs = new Map<string, SceneVisualBrief>();
  if (llm && params.storyboard) {
    try {
      briefs = await visualBriefs({ file: path.join(params.projectDir, 'visual-brief.json'), storyboard: params.storyboard, scenes: wanted, llm });
    } catch (e) {
      params.warn(`Dirección visual no disponible (${(e as Error).message}): se busca solo con la consulta del storyboard.`);
    }
  } else {
    params.warn('Sin IA para la dirección visual: se busca solo con la consulta del storyboard y se elige por etiquetas, sin revisión visual.');
  }
  if (!vision && extras.some((x) => x.name === 'openverse')) info('Openverse se omite: solo se usa con revisión visual activa (no está curado).');
  for (const b of briefs.values()) if (b.need === 'motion') if (all.find((s) => s.id === b.sceneId)?.visual.media !== 'video') info(`${b.sceneId}: la dirección visual pide movimiento; usa visual.media = 'video' para un clip.`);

  // 2 · Búsqueda y filtro de pertinencia
  const pool = new Map<string, Candidate[]>();
  // Un proveedor que falla por cuota, clave o caída deja de consultarse en esta ejecución (avisado una vez)
  const offline = new Set<string>(provider.available ? [] : [provider.name]);
  for (const scene of wanted) {
    const brief = briefs.get(scene.id);
    const fams = brief ? [brief.approach, ...QUERY_FAMILIES.filter((f) => f !== brief.approach)] : [];
    const queries: Array<{ family: Candidate['family']; q: string }> = [{ family: 'base', q: scene.visual.assetQuery! }];
    for (const f of fams) for (const q of brief!.queries[f]) if (!queries.some((x) => x.q === q)) queries.push({ family: f, q });
    const merged = new Map<string, Candidate>();
    // Fuentes abiertas: solo con las dos primeras búsquedas (base y familia principal), por ritmo y cuota anónima;
    // la NASA solo si el tema es suyo (espacio, Tierra desde arriba, clima, ciencia, aviación)
    const topicText = `${scene.visual.assetQuery} ${brief?.see ?? ''} ${queries.map((x) => x.q).join(' ')}`;
    // Video: solo el proveedor principal (Openverse y NASA aportan fotos) y clips de al menos 3 s
    const wantsVideo = scene.visual.media === 'video';
    const sources = wantsVideo ? [provider] : [provider, ...extras.filter((x) => (x.name !== 'nasa' || NASA_TOPICS.test(topicText) || brief?.category === 'science') && (x.name !== 'openverse' || vision))];
    for (const [n, { family, q }] of queries.slice(0, 6).entries()) {
      const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
      // Las fuentes se consultan en paralelo (Openverse tarda varios segundos por búsqueda)
      const active = sources.filter((src) => !offline.has(src.name) && (src === provider || n <= 1));
      const settled = await Promise.allSettled(
        active.map((src) => (wantsVideo ? src.searchVideos(q, { orientation: 'landscape', perPage: 20 }).then((r) => r.filter((a) => (a.duration ?? 0) >= 3)) : src.searchPhotos(q, { orientation: 'landscape', perPage: 20 }))),
      );
      settled.forEach((r, i) => {
        const src = active[i]!;
        if (r.status === 'rejected') {
          const e = r.reason as Error;
          if (e instanceof StockUnavailableError || src !== provider) {
            offline.add(src.name);
            params.warn(`${label(src)} no disponible (${e.message.slice(0, 120)})${src === provider ? '' : '; se sigue sin esta fuente'}.`);
          } else params.warn(`Búsqueda de foto fallida para "${q}" (${scene.id}): ${e.message}`);
          return;
        }
        const results = r.value.filter((a) => !brief?.avoid.length || !termMatches(a.description, brief.avoid).length);
        for (const { a, score } of rankRelevant(results, terms)) {
          const k = `${a.provider}:${a.id}`;
          const prev = merged.get(k);
          const coverage = terms.length ? termMatches(a.description, terms).length / terms.length : 0;
          if (!prev || coverage > (prev.coverage ?? 0) || (coverage === prev.coverage && score > prev.tagScore)) merged.set(k, { asset: a, family, query: q, tagScore: score, coverage });
        }
      });
    }
    // Lista corta: pertinencia por etiquetas + algo de popularidad, con resolución suficiente para la tarjeta.
    // Hasta 8 del proveedor principal y 3 de las fuentes abiertas, para que compitan sin desplazarlo.
    const rank = (x: Candidate, y: Candidate) => (y.coverage ?? 0) - (x.coverage ?? 0) || y.tagScore - x.tagScore || (y.asset.popularity?.downloads ?? 0) - (x.asset.popularity?.downloads ?? 0);
    const ok = [...merged.values()].filter((c) => c.asset.files.some((f) => f.width >= 900));
    const short = [...ok.filter((c) => c.asset.provider === provider.name).sort(rank).slice(0, 8), ...ok.filter((c) => c.asset.provider !== provider.name && (c.coverage ?? 0) > 0).sort(rank).slice(0, 3)];
    pool.set(scene.id, short);
  }

  // 3 · Señales visuales y revisión
  const jpegs = new Map<Candidate, Buffer>();
  for (const list of pool.values())
    for (const c of list) {
      if (!c.asset.preview) continue;
      try {
        const sig = await visualSignals(`${c.asset.provider}-${c.asset.id}`, c.asset.preview);
        c.hash = sig.hash;
        c.color = sig.color;
        jpegs.set(c, sig.jpeg);
      } catch (e) {
        info(`Miniatura no disponible (${c.asset.id}): ${(e as Error).message}`);
      }
    }
  if (vision && jpegs.size) {
    const entries = [...pool.entries()].flatMap(([sceneId, list]) => list.filter((c) => jpegs.has(c)).map((c, n) => ({ sceneId, c, key: `${sceneId}·${n + 1}` })));
    for (let i = 0; i < entries.length; i += 36) {
      const chunk = entries.slice(i, i + 36);
      const ids = [...new Set(chunk.map((e) => e.sceneId))];
      const user = ids
        .map((id) => {
          const s = wanted.find((x) => x.id === id)!;
          const b = briefs.get(id);
          const aspect = targetAspect(s, params.format);
          return `Scene ${id}: narration «${s.narration}» · on screen «${s.onScreenText}»${b ? ` · the audience should see: ${b.see}` : ` · search: ${s.visual.assetQuery}`} · frame ${aspect >= 1 ? 'horizontal' : 'vertical'} ${aspect.toFixed(2)}:1. Candidates: ${chunk.filter((e) => e.sceneId === id).map((e) => e.key).join(', ')}`;
        })
        .join('\n');
      try {
        const r = await llm!.generate({ label: 'la revisión visual de fotos', system: JUDGE_SYSTEM, user, schema: JudgeSchema, effort: 'low', images: chunk.map((e) => ({ label: e.key, jpeg: jpegs.get(e.c)! })) });
        for (const it of r.items) {
          const e = chunk.find((x) => x.key === it.key);
          if (e) e.c.judge = { relevance: Math.max(0, Math.min(10, it.relevance)), composition: Math.max(0, Math.min(10, it.composition)), reject: it.reject, note: it.note.slice(0, 80) } satisfies Judgement;
        }
      } catch (e) {
        params.warn(`Revisión visual de fotos fallida (${(e as Error).message}): se elige por etiquetas.`);
        break;
      }
    }
  }

  // Openverse no está curado: sin una revisión visual que lo haya visto, sus candidatos no compiten
  let droppedOpen = 0;
  for (const [id, list] of pool) {
    const keep = list.filter((c) => c.asset.provider !== 'openverse' || c.judge);
    droppedOpen += list.length - keep.length;
    pool.set(id, keep);
  }
  if (droppedOpen) params.warn(`${droppedOpen} fotos de Openverse descartadas: no pasaron la revisión visual (Openverse no está curado y podría traer personas reconocibles o contenido inapropiado).`);

  // 4 · Puntuación y asignación con variedad
  const scored = [...pool.entries()].map(([sceneId, list]) => {
    const s = wanted.find((x) => x.id === sceneId)!;
    const maxTag = list.reduce((m, c) => Math.max(m, c.tagScore), 0);
    const ctx = { maxTag, targetAspect: targetAspect(s, params.format), approach: briefs.get(sceneId)?.approach ?? null, minWidth: 900 };
    return { sceneId, candidates: list.map((c) => scoreCandidate(c, ctx)).sort((x, y) => y.score - x.score) };
  });
  const fixed = reused.map((a) => ({ asset: { provider: a.credit.provider, id: a.credit.assetId, author: a.credit.author } as StockAsset, family: 'base' as const, query: a.query, tagScore: 0 }));
  const pinned = new Map<string, { pick: Scored; adjusted: number; note: string | null }>();
  for (const s of scored) {
    const want = params.pins?.[s.sceneId];
    if (!want) continue;
    const c = s.candidates.find((x) => x.asset.id === want);
    if (c) pinned.set(s.sceneId, { pick: c, adjusted: c.score, note: 'elegida a mano' });
    else params.warn(`${s.sceneId}: el recurso ${want} no está entre sus candidatos; se elige automáticamente.`);
  }
  const picks = assignDiverse(
    scored.filter((s) => !pinned.has(s.sceneId)),
    { fixed: [...fixed, ...[...pinned.values()].map((p) => p.pick)], usedElsewhere: usedElsewhere(params.projectId) },
  );
  for (const [k, v] of pinned) picks.set(k, v);

  const out: SceneAsset[] = [];
  for (const { sceneId, candidates } of scored) {
    const scene = wanted.find((x) => x.id === sceneId)!;
    const brief = briefs.get(sceneId);
    let chosen = picks.get(sceneId);
    if (!chosen) {
      params.warn(`Sin foto que cumpla para ${sceneId} («${brief?.see ?? scene.visual.assetQuery}»); se compone sin imagen.`);
      continue;
    }
    // Descarga con alternativa: si el archivo ya no existe en origen (enlaces de Flickr, etc.), el siguiente candidato válido
    const keyOf = (c: Scored) => `${c.asset.provider}:${c.asset.id}`;
    const taken = new Set([...picks.values()].map((v) => keyOf(v.pick)));
    const first = chosen.pick;
    const tries = [first, ...candidates.filter((c) => c !== first && c.score >= MIN_SCORE && !c.judge?.reject && !taken.has(keyOf(c)))].slice(0, 3);
    let pick: Scored | null = null;
    let rel = '';
    let lastError = '';
    let clip: { width: number; height: number; durationSec: number } | null = null;
    for (const t of tries) {
      const isVideo = t.asset.kind === 'video';
      const file = isVideo ? videoSource(t.asset.files) : [...t.asset.files].filter((f) => f.width >= 900).sort((x, y) => x.width - y.width)[0];
      if (!file) continue;
      const ext = isVideo ? '.mp4' : path.extname(new URL(file.url).pathname).toLowerCase() || '.jpg';
      const r = path.join('assets', `${t.asset.provider}-${isVideo ? 'video-' : ''}${t.asset.id}${ext}`);
      const abs = path.join(params.projectDir, r);
      try {
        if (isVideo) clip = await prepareClip(file, t.asset.duration ?? CLIP_MAX_SEC, abs);
        else if (!fs.existsSync(abs)) {
          await download(file.url, abs);
          shrinkLarge(abs);
        }
        pick = t;
        rel = r;
        break;
      } catch (e) {
        lastError = (e as Error).message;
        fs.rmSync(abs, { force: true });
        if (t === first && tries.length > 1) info(`${sceneId}: no se pudo descargar ${t.asset.provider} ${t.asset.id} (${lastError}); se prueba el siguiente candidato.`);
      }
    }
    if (!pick) {
      params.warn(`No se pudo descargar ${scene.visual.media === 'video' ? 'el video' : 'la foto'} de ${sceneId}: ${lastError || 'sin archivo utilizable'}`);
      continue;
    }
    if (pick !== first) chosen = { pick, adjusted: pick.score, note: 'alternativa: la elegida no se pudo descargar' };
    try {
      out.push({
        sceneId,
        query: scene.visual.assetQuery!,
        file: rel,
        ...(clip ? { kind: 'video' as const, width: clip.width, height: clip.height, durationSec: clip.durationSec } : {}),
        credit: { provider: pick.asset.provider, assetId: pick.asset.id, kind: clip ? 'video' : 'photo', author: pick.asset.author, authorUrl: pick.asset.authorUrl, sourceUrl: pick.asset.pageUrl, license: pick.asset.license, ...(pick.asset.attribution ? { attribution: pick.asset.attribution } : {}) },
        score: Math.round(chosen.adjusted * 100) / 100,
        why: pick.why + (chosen.note ? ` · ${chosen.note}` : ''),
        brief: brief ? { see: brief.see, need: brief.need, approach: brief.approach } : undefined,
        locked: pinned.has(sceneId) || undefined,
        candidates: candidates.slice(0, 6).map((c) => ({
          provider: c.asset.provider,
          id: c.asset.id,
          preview: c.asset.preview,
          pageUrl: c.asset.pageUrl,
          author: c.asset.author,
          width: c.asset.width,
          height: c.asset.height,
          family: c.family,
          query: c.query,
          score: c.score,
          parts: c.parts,
          why: c.why,
          rejected: c.judge?.reject ? c.judge.note || 'descartada en la revisión' : undefined,
        })),
      });
      info(`${sceneId}: ${pick.asset.provider} ${pick.asset.id} (${chosen.adjusted.toFixed(1)}/10) — ${pick.why}`);
    } catch (e) {
      params.warn(`No se pudo descargar la foto de ${sceneId}: ${(e as Error).message}`);
    }
  }
  if (out.length) recordUsage(params.projectId, out.map((o) => ({ provider: o.credit.provider, assetId: o.credit.assetId, concept: o.sceneId })));
  return [...reused, ...out];
}

/**
 * Los originales de Openverse y NASA pueden medir 6000–8000 px y decenas de MB: se reducen a 2560 px de lado mayor
 * con sips (macOS) para no cargar Chromium durante el render. Sin sips (otro sistema) se deja el archivo tal cual.
 */
function shrinkLarge(file: string, max = 2560): void {
  const size = imageSize(file);
  // Un enlace caído suele devolver una página HTML: no es una foto
  if (!size) throw new Error('el archivo descargado no es una imagen JPEG/PNG legible');
  if (Math.max(size.width, size.height) <= max || process.platform !== 'darwin') return;
  const r = spawnSync('sips', ['-Z', String(max), file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`sips no pudo reducir la imagen: ${r.stderr.trim().slice(0, 120)}`);
}

/**
 * Crédito en pantalla. Sin cambios para Pixabay/Pexels («autor / proveedor»); con licencias que exigen
 * atribución (CC BY vía Openverse) añade la licencia: «autor · CC BY 2.0 / openverse». El texto completo va en creditos.txt.
 */
export function screenCredit(c: { author: string; provider: string; license: string; attribution?: string }): string {
  if (!c.attribution) return `${c.author} / ${c.provider}`;
  return `${c.author} · ${c.license.split(' — ')[0]} / ${c.provider}`;
}

/** Duración máxima de un clip preparado: ninguna escena del Director dura más (se ralentiza o congela si falta). */
export const CLIP_MAX_SEC = 14;

/** Archivo de origen de un video: el menor que llegue a 1080 en su lado corto (1920×1080); si no hay, el mayor. */
export function videoSource<F extends { width: number; height: number }>(files: F[]): F | undefined {
  const sorted = [...files].sort((a, b) => a.width * a.height - b.width * b.height);
  return sorted.find((f) => Math.min(f.width, f.height) >= 1080) ?? sorted[sorted.length - 1];
}

/** Tamaño de salida de un clip: lado mayor ≤ 1920, dimensiones pares. */
export function clipSize(w: number, h: number, maxSide = 1920): { width: number; height: number } {
  const s = Math.min(1, maxSide / Math.max(w, h));
  const even = (x: number) => Math.max(2, Math.round((x * s) / 2) * 2);
  return { width: even(w), height: even(h) };
}

/**
 * Prepara el clip para Remotion con su ffmpeg: salta el arranque (fundidos de entrada habituales en stock),
 * recorta a CLIP_MAX_SEC, sin audio, 30 fps (-r: este ffmpeg no trae el filtro fps), H.264 con GOP corto (OffthreadVideo extrae fotogramas al azar
 * sin decodificar segundos enteros) y lado mayor ≤ 1920. El original se descarga a la caché y se borra después.
 */
async function prepareClip(file: { url: string; width: number; height: number }, sourceSec: number, out: string): Promise<{ width: number; height: number; durationSec: number }> {
  const start = sourceSec > 6 ? 0.4 : 0;
  const durationSec = Math.round(Math.max(1, Math.min(CLIP_MAX_SEC, sourceSec - start - 0.1)) * 100) / 100;
  const size = clipSize(file.width, file.height);
  if (fs.existsSync(out)) return { ...size, durationSec };
  const raw = path.join(path.dirname(out), `.raw-${path.basename(out)}`);
  try {
    await download(file.url, raw);
    await ffmpeg(['-loglevel', 'error', '-ss', String(start), '-t', String(durationSec), '-i', raw, '-an', '-vf', `scale=${size.width}:${size.height},format=yuv420p`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '15', '-movflags', '+faststart', out]);
  } catch (e) {
    fs.rmSync(out, { force: true });
    throw e;
  } finally {
    fs.rmSync(raw, { force: true });
  }
  return { ...size, durationSec };
}
