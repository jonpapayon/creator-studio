import { loadSfxIndex } from '../../modules/director/sfx-library';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { ENV } from '../../shared/env';
import { PATHS } from '../../shared/paths';
import { StoryboardSchema, VideoRequestSchema } from '../../shared/storyboard';
import { DIMENSION_LABELS, FONT_STACKS, STYLES, type StyleSystem } from '../../shared/director-styles';
import { STYLE_DIMENSIONS } from '../../shared/storyboard';
import { deleteCustomStyle, listCustomStyles, lookupStyle, saveCustomStyle } from '../../modules/director/style-registry';
import { loadMusicLibrary } from '../../modules/audio/music';
import { readWav, toMono, writeWav } from '../../modules/audio/wav';
import { hasAnthropicCredentials } from '../../modules/director/llm';
import { createDirectorProject, DIRECTOR_DRAFT_PREFIX, DIRECTOR_JOB_PREFIX, directorPaths, listDirectorProjects, loadDirectorState, storyboardHash, updateDirectorState } from '../../modules/director/store';
import { defaultVoiceId, estimateCost, narrateScenes, voiceCatalog } from '../../modules/director/narration/engine';
import { prosodyReport } from '../../modules/director/narration/metrics';
import { DEFAULT_VOICE_STYLE } from '../../shared/narration';
import { enqueue } from '../../modules/pipeline/queue';
import { readJson, writeJson } from '../../modules/projects/store';
import { createCreativeStack, prepareProjectTimeline } from '../../modules/director/pipeline';
import type { SceneRegenerator } from '../../modules/director/creative/storyboard';
import { handleNarration } from './narration-routes';
import { posterFor } from './poster';
import { PronunciationSchema } from '../../shared/storyboard';

/**
 * API del AI Video Director (/api/director/*). Los trabajos van a la cola común,
 * procesada por el único worker de la app.
 */
export interface Helpers {
  json(res: http.ServerResponse, status: number, data: unknown): void;
  readBody(req: http.IncomingMessage): Promise<unknown>;
  streamFile(req: http.IncomingMessage, res: http.ServerResponse, file: string, type: string): void;
}

/** Estilos previstos: el selector los muestra, pero solo se pueden elegir los implementados. */
/** Texto de muestra (~12 s): gancho, pregunta, frase clave y remate, para oír la dirección completa. */
const VOICE_SAMPLE = {
  es: '¿Sabías que muchos negocios pierden clientes todos los días sin darse cuenta? No es falta de interés. Es que nadie responde a tiempo. Y ahí está la oportunidad.',
  en: 'Did you know that many businesses lose customers every day without noticing? It is not a lack of interest. Nobody answers in time. And that is the opportunity.',
} as const;

const StyleSchema = VideoRequestSchema.shape.voiceStyle.unwrap();
const SampleSchema = z.object({
  voice: z.string().min(1).max(80),
  speed: z.number().min(0.8).max(1.25).default(1),
  language: z.enum(['es', 'en']).default('es'),
  style: StyleSchema.default(DEFAULT_VOICE_STYLE),
  /** Texto propio o las primeras frases del guion de un proyecto. */
  text: z.string().max(600).optional(),
  projectId: z.string().regex(/^[a-z0-9-]+$/).optional(),
  allowPaid: z.boolean().default(false),
});

/** Primeras frases del guion de un proyecto (~12–15 s de voz). */
function projectSampleText(id: string): string | null {
  const p = directorPaths(id);
  if (!fs.existsSync(p.storyboard)) return null;
  const sb = StoryboardSchema.parse(readJson(p.storyboard));
  let text = '';
  for (const s of sb.scenes) {
    if (text.split(/\s+/).length >= 30) break;
    text = `${text} ${s.narration}`.trim();
  }
  return text;
}

const previews = new Map<string, ReturnType<typeof prepareProjectTimeline>>();

const PreviewSchema = z.object({ voice: z.string().min(1).max(80), speed: z.number().min(0.8).max(1.25).default(1), language: z.enum(['es', 'en']).default('es') });

function zodMessage(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join('.') || 'petición'}: ${i.message}`).join(' · ');
}

export async function handleDirector(req: http.IncomingMessage, res: http.ServerResponse, parts: string[], h: Helpers): Promise<void> {
  const method = req.method ?? 'GET';
  // Editor de narración por frases, proveedores y biblioteca de ElevenLabs
  if (await handleNarration(req, res, parts, h)) return;

  if (parts[2] === 'options' && method === 'GET') {
    const catalog = await voiceCatalog();
    const voices = catalog.filter((v) => /^(es|en)/.test(v.locale) || v.provider === 'openai' || v.provider === 'elevenlabs');
    const ttsError = voices.some((v) => v.available && !v.paid) ? null : 'No hay ninguna voz gratuita disponible (ejecuta npm run setup:voice).';
    return h.json(res, 200, {
      formats: [
        { id: '9:16', name: 'Vertical', detail: '1080 × 1920 · Reels, Shorts, TikTok' },
        { id: '1:1', name: 'Cuadrado', detail: '1080 × 1080 · feed' },
        { id: '16:9', name: 'Horizontal', detail: '1920 × 1080 · YouTube' },
      ],
      durations: [15, 30, 45, 60],
      styles: styleOptions(),
      dimensions: STYLE_DIMENSIONS.map((id) => ({ id, name: DIMENSION_LABELS[id] })),
      fonts: Object.entries(FONT_STACKS).map(([id, stack]) => ({ id, name: stack.split(',')[0]!.replace(/['"]/g, '') })),
      intensities: [
        { id: 'low', name: 'Sutil', detail: 'Movimientos suaves y pausados' },
        { id: 'medium', name: 'Equilibrada', detail: 'Ritmo de explainer profesional' },
        { id: 'high', name: 'Enérgica', detail: 'Entradas rápidas y amplias' },
      ],
      languages: [
        { id: 'es', name: 'Español' },
        { id: 'en', name: 'English' },
      ],
      voices,
      defaultVoice: { es: await defaultVoiceId('es'), en: await defaultVoiceId('en') },
      ttsError,
      creative: hasAnthropicCredentials() && process.env.DIRECTOR_LLM !== 'offline' ? { provider: 'claude', model: process.env.DIRECTOR_MODEL?.trim() || 'claude-opus-5-5' } : { provider: 'offline', model: null },
      musicTracks: loadMusicLibrary().tracks.filter((t) => !t.testOnly).length,
      sfxSamples: loadSfxIndex()?.items.length ?? 0,
      stock: Boolean(ENV.stockProvider === 'pexels' ? ENV.pexelsApiKey : ENV.pixabayApiKey),
      // Proyectos nuevos: con efectos importados, la biblioteca por defecto (los existentes conservan «synth»)
      defaults: { ...VideoRequestSchema.parse({ prompt: 'valores por defecto' }), ...(loadSfxIndex()?.items.length ? { sfxMode: 'auto' as const } : {}) },
    });
  }

  // Dirección creativa: análisis + recomendación (estilo, mezcla, looks) y dos alternativas
  if (parts[2] === 'direction' && method === 'POST') {
    const body = VideoRequestSchema.safeParse(await h.readBody(req));
    if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
    return h.json(res, 200, await createCreativeStack().art.propose(body.data));
  }

  // Direcciones personalizadas (library/styles): listar, guardar y borrar
  if (parts[2] === 'styles' && !parts[3] && method === 'GET') return h.json(res, 200, { styles: listCustomStyles() });
  if (parts[2] === 'styles' && !parts[3] && method === 'POST') {
    const body = z.object({ id: z.string().optional(), name: z.string().trim().min(2).max(60), description: z.string().max(300).optional(), direction: z.unknown() }).safeParse(await h.readBody(req));
    if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
    try {
      const saved = saveCustomStyle(body.data as Parameters<typeof saveCustomStyle>[0]);
      return h.json(res, 200, { style: saved, styles: styleOptions() });
    } catch (e) {
      return h.json(res, 400, { error: (e as Error).message });
    }
  }
  if (parts[2] === 'styles' && parts[3] && method === 'DELETE') {
    try {
      deleteCustomStyle(parts[3]);
      return h.json(res, 200, { styles: styleOptions() });
    } catch (e) {
      return h.json(res, 400, { error: (e as Error).message });
    }
  }

  // Etapa de concepto: 2–3 propuestas para que el usuario elija antes de crear el proyecto
  if (parts[2] === 'concepts' && method === 'POST') {
    const body = VideoRequestSchema.safeParse(await h.readBody(req));
    if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
    const creative = createCreativeStack();
    if (!creative.concept) return h.json(res, 400, { error: 'Proponer conceptos requiere Claude (ANTHROPIC_API_KEY o `ant auth login`).' });
    return h.json(res, 200, await creative.concept.propose(body.data));
  }

  // Catálogo completo del Natural Voice Engine
  if (parts[2] === 'voices' && method === 'GET') {
    return h.json(res, 200, { voices: await voiceCatalog(), defaults: { es: await defaultVoiceId('es'), en: await defaultVoiceId('en') }, sample: VOICE_SAMPLE });
  }

  // Muestra dirigida (10–15 s) con métricas de prosodia; devuelve JSON con la URL del audio
  if ((parts[2] === 'voice-sample' || parts[2] === 'voice-preview') && method === 'POST') {
    const body = SampleSchema.safeParse(await h.readBody(req));
    if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
    const b = body.data;
    const entry = (await voiceCatalog()).find((v) => v.id === b.voice);
    if (!entry) return h.json(res, 400, { error: 'Voz desconocida' });
    if (!entry.available) return h.json(res, 400, { error: `${entry.name}: ${entry.reason}` });
    const text = (b.text?.trim() || (b.projectId && projectSampleText(b.projectId)) || VOICE_SAMPLE[b.language]).slice(0, 600);
    const cost = entry.paid ? estimateCost(b.voice, text, undefined, b.style) : null;
    if (entry.paid && !b.allowPaid) return h.json(res, 402, { error: `${entry.name} es de pago: esta muestra cuesta ≈US$${(cost ?? 0).toFixed(4)}. Confirma el coste para generarla.`, cost });
    const t0 = Date.now();
    const scenes = [{ id: 's1', narration: text }];
    const [sc] = await narrateScenes(scenes, { voice: b.voice, speed: b.speed, style: b.style, language: b.language });
    const key = crypto.createHash('sha1').update(JSON.stringify(b) + text).digest('hex').slice(0, 16);
    const file = path.join(PATHS.cache, 'tts-preview', `${key}.wav`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeWav(file, { sampleRate: sc!.sampleRate, channels: [sc!.samples] });
    const prosody = prosodyReport([{ samples: sc!.samples, words: text.split(/\s+/).length }], sc!.sampleRate);
    if (parts[2] === 'voice-preview') return h.streamFile(req, res, file, 'audio/wav');
    return h.json(res, 200, { audio: `/api/director/voice-sample/${key}.wav`, durationSec: sc!.durationSec, segments: sc!.segments, prosody: { withinStd: prosody.withinStd, wordsPerSec: prosody.wordsPerSec, f0Hz: prosody.segments[0]?.f0Hz ?? null }, generatedMs: Date.now() - t0, cost, text });
  }
  if (parts[2] === 'voice-sample' && parts[3] && method === 'GET') {
    if (!/^[a-f0-9]{16}\.wav$/.test(parts[3])) return h.json(res, 404, { error: 'No encontrado' });
    const file = path.join(PATHS.cache, 'tts-preview', parts[3]);
    if (!fs.existsSync(file)) return h.json(res, 404, { error: 'No encontrado' });
    return h.streamFile(req, res, file, 'audio/wav');
  }

  if (parts[2] === 'projects' && !parts[3]) {
    if (method === 'GET') return h.json(res, 200, listDirectorProjects());
    if (method === 'POST') {
      const body = VideoRequestSchema.safeParse(await h.readBody(req));
      if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
      const unknown = styleProblem(body.data);
      if (unknown) return h.json(res, 400, { error: unknown });
      const { id } = createDirectorProject(body.data);
      enqueue(`${DIRECTOR_JOB_PREFIX}${id}`);
      return h.json(res, 201, { id });
    }
  }

  if (parts[2] === 'projects' && parts[3]) {
    const id = parts[3];
    const p = directorPaths(id); // valida el id
    if (!fs.existsSync(p.request)) return h.json(res, 404, { error: 'Proyecto no encontrado' });
    const state = loadDirectorState(id);

    if (!parts[4] && method === 'GET') {
      const read = <T>(f: string): T | null => (fs.existsSync(f) ? readJson<T>(f) : null);
      const storyboard = read(p.storyboard);
      return h.json(res, 200, {
        state,
        request: readJson(p.request),
        brief: read(p.brief),
        storyboard: storyboard ? StoryboardSchema.parse(storyboard) : null,
        quality: read(p.quality),
        concept: read(p.concept),
        report: read(p.report),
      });
    }
    if (parts[4] === 'video' && method === 'GET') {
      if (!state.result || !fs.existsSync(state.result.file)) return h.json(res, 404, { error: 'Sin video' });
      return h.streamFile(req, res, state.result.file, 'video/mp4');
    }
    if (parts[4] === 'poster' && method === 'GET') {
      const src = state.result?.file ?? state.draft?.file;
      const poster = src ? await posterFor(src) : null;
      if (!poster) return h.json(res, 404, { error: 'Sin miniatura' });
      res.setHeader('Cache-Control', 'private, max-age=300');
      return h.streamFile(req, res, poster, 'image/jpeg');
    }
    if (parts[4] === 'draft-video' && method === 'GET') {
      if (!state.draft || !fs.existsSync(state.draft.file)) return h.json(res, 404, { error: 'Sin borrador' });
      return h.streamFile(req, res, state.draft.file, 'video/mp4');
    }
    if (parts[4] === 'srt' && method === 'GET') {
      if (!state.result || !fs.existsSync(state.result.srt)) return h.json(res, 404, { error: 'Sin subtítulos' });
      res.writeHead(200, { 'Content-Type': 'application/x-subrip; charset=utf-8', 'Content-Disposition': `attachment; filename="${path.basename(state.result.srt)}"` });
      return void fs.createReadStream(state.result.srt).pipe(res);
    }
    if (parts[4] === 'download' && method === 'GET') {
      if (!state.result || !fs.existsSync(state.result.file)) return h.json(res, 404, { error: 'Sin video' });
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(state.result.file).size, 'Content-Disposition': `attachment; filename="${path.basename(state.result.file)}"` });
      return void fs.createReadStream(state.result.file).pipe(res);
    }
    // Reanudar o volver a renderizar: reutiliza los artefactos existentes (storyboard incluido)
    if (parts[4] === 'run' && method === 'POST') {
      if (state.status === 'processing' || state.status === 'queued') return h.json(res, 409, { error: 'El proyecto ya está en la cola' });
      const draft = Boolean(((await h.readBody(req).catch(() => ({}))) as { draft?: boolean } | null)?.draft);
      updateDirectorState(id, { status: 'queued', progress: 0, detail: draft ? 'En cola (borrador)' : 'En cola', error: null });
      enqueue(`${draft ? DIRECTOR_DRAFT_PREFIX : DIRECTOR_JOB_PREFIX}${id}`);
      return h.json(res, 200, { ok: true });
    }
    const busy = state.status === 'processing' || state.status === 'queued';

    // ---------- Regenerar solo la narración (storyboard intacto) ----------
    if (parts[4] === 'narration' && method === 'POST') {
      if (busy) return h.json(res, 409, { error: 'Espera a que termine el render' });
      const body = z.object({ voice: z.string().min(1).max(80), voiceSpeed: z.number().min(0.8).max(1.25), voiceStyle: StyleSchema, allowPaid: z.boolean().default(false), render: z.boolean().default(true), pronunciations: z.array(PronunciationSchema).max(100).optional() }).safeParse(await h.readBody(req));
      if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
      const entry = (await voiceCatalog()).find((v) => v.id === body.data.voice);
      if (!entry?.available) return h.json(res, 400, { error: entry ? `${entry.name}: ${entry.reason}` : 'Voz desconocida' });
      if (entry.paid && !body.data.allowPaid && body.data.render) return h.json(res, 402, { error: `${entry.name} es de pago: confirma el coste estimado.` });
      const prev = readJson<{ pronunciations?: unknown }>(p.request);
      const request = VideoRequestSchema.parse({ ...prev, voice: body.data.voice, voiceSpeed: body.data.voiceSpeed, voiceStyle: body.data.voiceStyle, allowPaid: body.data.allowPaid, pronunciations: body.data.pronunciations ?? prev.pronunciations ?? [] });
      writeJson(p.request, request);
      fs.rmSync(p.voiceSettings, { force: true });
      if (body.data.render) {
        updateDirectorState(id, { status: 'queued', progress: 0, detail: 'En cola (nueva narración)', error: null });
        enqueue(`${DIRECTOR_JOB_PREFIX}${id}`);
      }
      return h.json(res, 200, { ok: true, request });
    }

    // ---------- Editor de storyboard ----------
    if (parts[4] === 'storyboard' && method === 'PUT') {
      if (busy) return h.json(res, 409, { error: 'Espera a que termine el render para editar' });
      const body = (await h.readBody(req)) as { storyboard?: unknown };
      const parsed = StoryboardSchema.safeParse(body.storyboard);
      if (!parsed.success) return h.json(res, 400, { error: zodMessage(parsed.error), issues: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })) });
      const sb = parsed.data;
      sb.scenes[0]!.transition = 'cut'; // la primera escena nunca entra con transición
      const before = fs.existsSync(p.storyboard) ? fs.readFileSync(p.storyboard, 'utf8') : '';
      writeJson(p.storyboard, sb);
      if (before !== fs.readFileSync(p.storyboard, 'utf8')) {
        // Si el contenido vuelve a ser el del último render (cambios deshechos), no hay nada pendiente
        const rendered = loadDirectorState(id)?.renderedStoryboard;
        updateDirectorState(id, { edited: !rendered || rendered !== storyboardHash(p.storyboard), title: sb.title });
      }
      return h.json(res, 200, { storyboard: sb });
    }
    if (parts[4] === 'scenes' && parts[5] && parts[6] === 'regenerate' && method === 'POST') {
      if (busy) return h.json(res, 409, { error: 'Espera a que termine el render para editar' });
      const body = z.object({ mode: z.enum(['all', 'visual']).default('all'), instruction: z.string().max(400).optional() }).safeParse(await h.readBody(req));
      if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
      const creative = createCreativeStack();
      if (!('regenerateScene' in creative.storyboard)) return h.json(res, 400, { error: 'Regenerar escenas requiere Claude (ANTHROPIC_API_KEY o `ant auth login`).' });
      if (!fs.existsSync(p.brief) || !fs.existsSync(p.storyboard)) return h.json(res, 400, { error: 'El proyecto aún no tiene storyboard' });
      const regen = creative.storyboard as unknown as SceneRegenerator;
      const sb = await regen.regenerateScene(VideoRequestSchema.parse(readJson(p.request)), readJson(p.brief), StoryboardSchema.parse(readJson(p.storyboard)), parts[5], body.data);
      writeJson(p.storyboard, sb);
      updateDirectorState(id, { edited: true });
      return h.json(res, 200, { storyboard: sb });
    }
    if (parts[4] === 'preview' && method === 'POST') {
      if (busy) return h.json(res, 409, { error: 'Espera a que termine el render' });
      if (!fs.existsSync(p.storyboard)) return h.json(res, 400, { error: 'El proyecto aún no tiene storyboard' });
      // Una preparación a la vez por proyecto (voz y sincronización solo de las escenas cambiadas)
      const running = previews.get(id) ?? prepareProjectTimeline(id).finally(() => previews.delete(id));
      previews.set(id, running);
      const r = await running;
      return h.json(res, 200, { ...r, audio: `/api/director/projects/${id}/files/audio/voice.wav?t=${Date.now()}`, baseUrl: `/api/director/projects/${id}/files/` });
    }
    // Forma de onda de la voz preparada (para la línea de tiempo del editor): picos normalizados
    if (parts[4] === 'waveform' && method === 'GET') {
      const wav = path.join(p.dir, 'audio', 'voice.wav');
      if (!fs.existsSync(wav)) return h.json(res, 404, { error: 'Sin voz preparada: abre la vista previa' });
      const x = toMono(readWav(wav));
      const N = 800;
      const step = Math.max(1, Math.floor(x.length / N));
      const peaks: number[] = [];
      for (let i = 0; i < N && i * step < x.length; i++) {
        let m = 0;
        for (let k = i * step; k < Math.min(x.length, (i + 1) * step); k++) m = Math.max(m, Math.abs(x[k]!));
        peaks.push(Math.round(m * 1000) / 1000);
      }
      return h.json(res, 200, { peaks, durationSec: x.length / 48000 });
    }
    if (parts[4] === 'files' && parts.length > 5 && method === 'GET') {
      const rel = parts.slice(5).map(decodeURIComponent).join('/');
      if (!/^(assets\/[\w.-]+|audio\/(voice|narration-full)\.wav)$/.test(rel)) return h.json(res, 404, { error: 'No encontrado' });
      const file = path.join(p.dir, rel);
      if (!fs.existsSync(file)) return h.json(res, 404, { error: 'No encontrado' });
      const type = rel.endsWith('.wav') ? 'audio/wav' : rel.endsWith('.png') ? 'image/png' : 'image/jpeg';
      return h.streamFile(req, res, file, type);
    }

    if (parts[4] === 'open-folder' && method === 'POST') {
      const dir = state.result ? path.dirname(state.result.file) : p.dir;
      execFile('open', [dir]);
      return h.json(res, 200, { ok: true, dir });
    }
  }
  return h.json(res, 404, { error: 'No encontrado' });
}

/** Estilos para la interfaz: integrados (agrupados por dirección) y personalizados, con lo necesario para la vista previa. */
function styleOptions() {
  const view = (s: StyleSystem, custom = false) => ({
    id: s.id,
    name: s.name,
    family: s.family,
    description: s.description,
    bestFor: s.bestFor,
    custom,
    available: true,
    palette: s.palette,
    inverted: s.inverted ?? null,
    traits: { pace: s.rhythm.pace, density: s.layout.density, depth: s.depth, texture: s.texture.kind, motion: s.motion.kind, transitions: s.transitions, captions: s.captions },
    look: { display: s.fonts.display, displayWeight: s.fonts.displayWeight, transform: s.type.transform, tracking: s.type.tracking, emphasis: s.type.emphasis, captions: s.captions, label: s.fonts.label, radius: s.radius, align: s.layout.align },
  });
  const custom = listCustomStyles().flatMap((c) => {
    const st = lookupStyle(c.id);
    return st ? [{ ...view(st, true), description: c.description || st.description, direction: c.direction }] : [];
  });
  return [...Object.values(STYLES).map((s) => view(s)), ...custom];
}

/** Estilos desconocidos en una petición (id inexistente o borrado): mensaje de error o null. */
function styleProblem(r: { style: string; direction: { base: string; blend: Array<{ style: string }>; looks: string[] } | null }): string | null {
  const ids = [r.style === 'auto' ? null : r.style, r.direction?.base, ...(r.direction?.blend.map((b) => b.style) ?? []), ...(r.direction?.looks ?? [])].filter((x): x is string => !!x);
  const missing = ids.filter((id) => !lookupStyle(id));
  return missing.length ? `Estilo desconocido: ${missing.join(', ')}` : null;
}
