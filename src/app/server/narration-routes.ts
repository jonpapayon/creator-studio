import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { sentencesOf, type NarrationSegment, type SegmentOverride } from '../../shared/narration';
import { SegmentOverrideSchema, StoryboardSchema, VideoRequestSchema, type Storyboard } from '../../shared/storyboard';
import { writeWav } from '../../modules/audio/wav';
import { readJson, writeJson } from '../../modules/projects/store';
import { directorPaths, loadDirectorState, storyboardHash, updateDirectorState } from '../../modules/director/store';
import { narrationScenes } from '../../modules/director/pipeline';
import { analyzeFor, contextFor, estimateCost, joinScenes, narrateScenes, providerFor, renderSegments, segmentAudioFile, segmentAudioKey, SEG_CACHE, USAGE_LOG, voiceCatalog } from '../../modules/director/narration/engine';
import { elevenAccents, elevenAddLibraryVoice, elevenConfig, elevenLibrary, elevenSubscription, estimateElevenCredits, ELEVEN_MODELS } from '../../modules/director/narration/elevenlabs';
import { ChatterboxProvider } from '../../modules/director/narration/providers';
import { comparePronunciation, transcribe } from '../../modules/director/narration/verify';
import type { Helpers } from './director-routes';

/**
 * Editor de narración por frases y estado de proveedores de voz.
 *
 *   GET  /api/director/providers                      estado y configuración (sin exponer claves)
 *   GET  /api/director/elevenlabs/library|accents     biblioteca pública de ElevenLabs
 *   POST /api/director/elevenlabs/voices              añadir una voz de la biblioteca a tu cuenta
 *   GET  /api/director/segment-audio/<key>.wav        audio final de una frase
 *   GET  /api/director/projects/<id>/narration        frases con su estado, audio e historial
 *   POST /api/director/projects/<id>/narration/segment   editar/regenerar UNA frase
 *   POST /api/director/projects/<id>/narration/full      narración completa (solo con frases ya generadas)
 */
const HISTORY_MAX = 8;

interface HistoryItem {
  key: string;
  take: number;
  text: string;
  voice: string;
  at: string;
}

const historyFile = (id: string) => path.join(directorPaths(id).dir, 'narration-history.json');
const readHistory = (id: string): Record<string, HistoryItem[]> => (fs.existsSync(historyFile(id)) ? readJson(historyFile(id)) : {});
const segId = (s: { sceneId: string; pos: number }) => `${s.sceneId}:${s.pos}`;
const audioUrl = (key: string) => `/api/director/segment-audio/${key}.wav`;
const durationOf = (key: string) => {
  const f = segmentAudioFile(key);
  return fs.existsSync(f) ? Math.max(0, fs.statSync(f).size - 44) / 3 / 48000 : null;
};

function zodMessage(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join('.') || 'petición'}: ${i.message}`).join(' · ');
}

/** Contexto común: petición, storyboard, frases analizadas, proveedor y la voz elegida. */
async function load(id: string) {
  const p = directorPaths(id);
  const request = VideoRequestSchema.parse(readJson(p.request));
  if (!fs.existsSync(p.storyboard)) throw Object.assign(new Error('El proyecto aún no tiene storyboard'), { status: 400 });
  const storyboard = StoryboardSchema.parse(readJson(p.storyboard));
  const catalog = await voiceCatalog();
  const voice = request.voice ?? catalog.find((v) => v.available && !v.paid && v.locale.startsWith(request.language))?.id ?? 'Paulina';
  const entry = catalog.find((v) => v.id === voice) ?? null;
  const provider = providerFor(voice);
  const opts = { voice, speed: request.voiceSpeed, style: request.voiceStyle, language: request.language, pronunciations: request.pronunciations };
  const segments = analyzeFor(narrationScenes(storyboard), opts);
  const ctx = contextFor(opts, segments);
  return { p, request, storyboard, voice, entry, provider, segments, ctx, opts };
}

function segmentView(s: NarrationSegment, key: string, storyboard: Storyboard, history: HistoryItem[]) {
  const scene = storyboard.scenes.find((x) => x.id === s.sceneId);
  const ready = fs.existsSync(segmentAudioFile(key));
  return {
    sceneId: s.sceneId,
    pos: s.pos,
    index: s.index,
    text: s.text,
    spoken: s.spoken,
    role: s.role,
    emphasis: s.emphasis,
    userEmphasis: s.userEmphasis,
    pauseAfterMs: s.pauseAfterMs,
    rate: s.rate,
    energy: s.energy,
    emotion: s.emotion,
    take: s.take,
    instruction: s.instruction,
    override: (scene?.voiceSegments?.[s.pos] ?? null) as SegmentOverride | null,
    key,
    ready,
    audio: ready ? audioUrl(key) : null,
    durationSec: ready ? durationOf(key) : null,
    chars: s.spoken.length,
    history: history.filter((h) => fs.existsSync(segmentAudioFile(h.key))).map((h) => ({ ...h, audio: audioUrl(h.key), durationSec: durationOf(h.key) })),
  };
}

function costOf(voice: string, style: Parameters<typeof estimateCost>[3], chars: number, text: string) {
  const usd = estimateCost(voice, text, undefined, style);
  if (usd === null) return null;
  const credits = voice.startsWith('elevenlabs:') ? estimateElevenCredits(chars, style?.model || elevenConfig().model) : null;
  return { usd: Math.round(usd * 10000) / 10000, credits, chars };
}

/** Guarda el storyboard y marca el proyecto como editado si cambió respecto al último render. */
function saveStoryboard(id: string, sb: Storyboard) {
  const p = directorPaths(id);
  const before = fs.readFileSync(p.storyboard, 'utf8');
  writeJson(p.storyboard, sb);
  if (before !== fs.readFileSync(p.storyboard, 'utf8')) {
    const rendered = loadDirectorState(id)?.renderedStoryboard;
    updateDirectorState(id, { edited: !rendered || rendered !== storyboardHash(p.storyboard) });
  }
}

export async function handleNarration(req: http.IncomingMessage, res: http.ServerResponse, parts: string[], h: Helpers): Promise<boolean> {
  const method = req.method ?? 'GET';
  try {
    /* ------------------------------ proveedores ------------------------------ */
    if (parts[2] === 'providers' && method === 'GET') {
      const c = elevenConfig();
      const eleven: Record<string, unknown> = { configured: Boolean(c.key), model: c.model, outputFormat: c.outputFormat, usdPer1k: c.usdPer1k, models: ELEVEN_MODELS.map(({ id, name, note, creditsPerChar }) => ({ id, name, note, creditsPerChar })) };
      if (c.key) {
        try {
          eleven.subscription = await elevenSubscription();
        } catch (e) {
          eleven.error = (e as Error).message;
        }
      }
      return void h.json(res, 200, {
        elevenlabs: eleven,
        openai: { configured: Boolean(process.env.OPENAI_API_KEY?.trim()) },
        azure: { configured: Boolean(process.env.AZURE_SPEECH_KEY?.trim() && process.env.AZURE_SPEECH_REGION?.trim()) },
        chatterbox: { installed: ChatterboxProvider.available() },
        usage: recentUsage(),
      }), true;
    }
    if (parts[2] === 'elevenlabs' && parts[3] === 'library' && method === 'GET') {
      const q = new URL(req.url ?? '/', 'http://x').searchParams;
      const voices = await elevenLibrary({ language: q.get('language') ?? 'es', accent: q.get('accent') ?? undefined, gender: q.get('gender') ?? undefined, search: q.get('search') ?? undefined });
      return void h.json(res, 200, { voices }), true;
    }
    if (parts[2] === 'elevenlabs' && parts[3] === 'accents' && method === 'GET') {
      const q = new URL(req.url ?? '/', 'http://x').searchParams;
      return void h.json(res, 200, { accents: await elevenAccents(q.get('language') ?? 'es') }), true;
    }
    if (parts[2] === 'elevenlabs' && parts[3] === 'voices' && method === 'POST') {
      const b = z.object({ publicOwnerId: z.string().regex(/^[\w-]{4,80}$/), voiceId: z.string().regex(/^[\w-]{4,80}$/), name: z.string().min(1).max(60) }).safeParse(await h.readBody(req));
      if (!b.success) return void h.json(res, 400, { error: zodMessage(b.error) }), true;
      const voiceId = await elevenAddLibraryVoice(b.data.publicOwnerId, b.data.voiceId, b.data.name);
      return void h.json(res, 200, { voice: `elevenlabs:${voiceId}` }), true;
    }
    if (parts[2] === 'segment-audio' && parts[3] && method === 'GET') {
      if (!/^[a-f0-9]{20}\.wav$/.test(parts[3])) return void h.json(res, 404, { error: 'No encontrado' }), true;
      const file = path.join(SEG_CACHE, parts[3]);
      if (!fs.existsSync(file)) return void h.json(res, 404, { error: 'No encontrado' }), true;
      return void h.streamFile(req, res, file, 'audio/wav'), true;
    }

    /* ------------------------- editor de narración ------------------------- */
    if (parts[2] !== 'projects' || !parts[3] || parts[4] !== 'narration' || (parts[5] && !['segment', 'full'].includes(parts[5]))) return false;
    if (!parts[5] && method !== 'GET') return false; // POST /narration (cambio de voz) lo atiende director-routes
    const id = parts[3];
    const state = loadDirectorState(id);
    const busy = state.status === 'processing' || state.status === 'queued';

    if (!parts[5] && method === 'GET') {
      const L = await load(id);
      const hist = readHistory(id);
      const segs = L.segments.map((s) => segmentView(s, segmentAudioKey(L.provider, s, L.ctx), L.storyboard, hist[segId(s)] ?? []));
      const missing = segs.filter((s) => !s.ready);
      const fullFile = path.join(L.p.dir, 'audio', 'narration-full.wav');
      return void h.json(res, 200, {
        voice: L.voice,
        voiceEntry: L.entry,
        provider: { name: L.provider.name, capabilities: L.provider.capabilities },
        speed: L.request.voiceSpeed,
        style: L.request.voiceStyle,
        language: L.request.language,
        pronunciations: L.request.pronunciations,
        allowPaid: L.request.allowPaid,
        busy,
        segments: segs,
        missing: { count: missing.length, chars: missing.reduce((a, s) => a + s.chars, 0), cost: costOf(L.voice, L.request.voiceStyle, missing.reduce((a, s) => a + s.chars, 0), missing.map((s) => s.spoken).join(' ')) },
        totalCost: costOf(L.voice, L.request.voiceStyle, segs.reduce((a, s) => a + s.chars, 0), segs.map((s) => s.spoken).join(' ')),
        full: missing.length === 0 && fs.existsSync(fullFile) ? `/api/director/projects/${id}/files/audio/narration-full.wav?t=${fs.statSync(fullFile).mtimeMs}` : null,
      }), true;
    }

    if (parts[5] === 'segment' && method === 'POST') {
      if (busy) return void h.json(res, 409, { error: 'Espera a que termine el render' }), true;
      const B = z
        .object({
          sceneId: z.string().regex(/^s\d+$/),
          pos: z.number().int().min(0).max(15),
          text: z.string().trim().min(2).max(320).optional(),
          override: SegmentOverrideSchema.optional(),
          newTake: z.boolean().default(false),
          /** Volver a una toma anterior del historial. */
          take: z.number().int().min(0).max(999).optional(),
          render: z.boolean().default(true),
          verify: z.boolean().default(true),
          allowPaid: z.boolean().default(false),
        })
        .safeParse(await h.readBody(req));
      if (!B.success) return void h.json(res, 400, { error: zodMessage(B.error) }), true;
      const b = B.data;
      let L = await load(id);
      const sb = structuredClone(L.storyboard);
      const scene = sb.scenes.find((s) => s.id === b.sceneId);
      if (!scene) return void h.json(res, 404, { error: 'Escena no encontrada' }), true;
      const sentences = sentencesOf(scene.narration);
      if (b.pos >= sentences.length) return void h.json(res, 404, { error: 'Frase no encontrada' }), true;
      if (b.text !== undefined) {
        let t = b.text.replace(/\s+/g, ' ').trim();
        if (!/[.!?…]$/.test(t)) t += '.';
        if (sentencesOf(t).length !== 1) return void h.json(res, 400, { error: 'Escribe una sola frase (para añadir otra, usa el editor de storyboard).' }), true;
        sentences[b.pos] = t;
        scene.narration = sentences.join(' ');
      }
      const ovs = [...(scene.voiceSegments ?? [])];
      while (ovs.length <= b.pos) ovs.push(null);
      let ov: SegmentOverride = { ...(ovs[b.pos] ?? {}), ...(b.override ?? {}) };
      const current = L.segments.find((s) => s.sceneId === b.sceneId && s.pos === b.pos)!;
      if (b.newTake) {
        const used = [current.take, ...(readHistory(id)[segId(current)] ?? []).map((x) => x.take)];
        ov = { ...ov, take: Math.max(...used) + 1 };
      } else if (b.take !== undefined) ov = { ...ov, take: b.take };
      ovs[b.pos] = Object.values(ov).some((v) => v !== null && v !== undefined) ? ov : null;
      scene.voiceSegments = ovs;
      const parsed = StoryboardSchema.safeParse(sb);
      if (!parsed.success) return void h.json(res, 400, { error: zodMessage(parsed.error) }), true;
      saveStoryboard(id, parsed.data);
      L = await load(id);
      const seg = L.segments.find((s) => s.sceneId === b.sceneId && s.pos === b.pos)!;
      const key = segmentAudioKey(L.provider, seg, L.ctx);
      let check: ReturnType<typeof comparePronunciation> | null = null;
      if (b.render && !fs.existsSync(segmentAudioFile(key))) {
        if (L.entry && !L.entry.available) return void h.json(res, 400, { error: `${L.entry.name}: ${L.entry.reason}` }), true;
        const cost = costOf(L.voice, L.request.voiceStyle, seg.spoken.length, seg.spoken);
        if (L.entry?.paid && !b.allowPaid) return void h.json(res, 402, { error: `${L.entry.name} es de pago: esta frase cuesta ≈${cost?.credits ? `${cost.credits} créditos, ` : ''}US$${(cost?.usd ?? 0).toFixed(4)}. Confirma el coste.`, cost }), true;
        const [a] = await renderSegments(L.provider, [seg], L.ctx);
        if (b.verify) check = comparePronunciation(seg.text, await transcribe(a!.samples, L.request.language).catch(() => seg.text));
      }
      if (fs.existsSync(segmentAudioFile(key))) {
        const hist = readHistory(id);
        // Una toma ya conocida pasa al final (es la actual) en lugar de duplicarse
        const list = (hist[segId(seg)] ?? []).filter((x) => x.key !== key);
        list.push({ key, take: seg.take, text: seg.text, voice: L.voice, at: new Date().toISOString() });
        hist[segId(seg)] = list.slice(-HISTORY_MAX);
        writeJson(historyFile(id), hist);
      }
      const hist = readHistory(id);
      return void h.json(res, 200, { segment: segmentView(seg, key, L.storyboard, hist[segId(seg)] ?? []), check, storyboard: L.storyboard }), true;
    }

    if (parts[5] === 'full' && method === 'POST') {
      const L = await load(id);
      const narr = await narrateScenes(narrationScenes(L.storyboard), { ...L.opts, cachedOnly: true });
      const file = path.join(L.p.dir, 'audio', 'narration-full.wav');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const x = joinScenes(narr);
      writeWav(file, { sampleRate: 48000, channels: [x] });
      return void h.json(res, 200, { audio: `/api/director/projects/${id}/files/audio/narration-full.wav?t=${Date.now()}`, durationSec: x.length / 48000 }), true;
    }
    return false;
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    h.json(res, status === 500 ? 502 : status, { error: (e as Error).message });
    return true;
  }
}

/** Uso de proveedores de pago en los últimos 30 días (registro local). */
function recentUsage() {
  if (!fs.existsSync(USAGE_LOG)) return [];
  const since = Date.now() - 30 * 86400_000;
  const by = new Map<string, { provider: string; chars: number; credits: number; requests: number }>();
  for (const line of fs.readFileSync(USAGE_LOG, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const u = JSON.parse(line) as { at: string; provider: string; chars: number; credits: number | null };
      if (Date.parse(u.at) < since) continue;
      const r = by.get(u.provider) ?? { provider: u.provider, chars: 0, credits: 0, requests: 0 };
      r.chars += u.chars;
      r.credits += u.credits ?? u.chars;
      r.requests++;
      by.set(u.provider, r);
    } catch {
      /* línea corrupta */
    }
  }
  return [...by.values()];
}
