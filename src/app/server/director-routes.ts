import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { ENV } from '../../shared/env';
import { PATHS } from '../../shared/paths';
import { StoryboardSchema, VideoRequestSchema } from '../../shared/storyboard';
import { STYLES } from '../../shared/director-styles';
import { loadMusicLibrary } from '../../modules/audio/music';
import { writeWav } from '../../modules/audio/wav';
import { hasAnthropicCredentials } from '../../modules/director/llm';
import { createDirectorProject, DIRECTOR_JOB_PREFIX, directorPaths, listDirectorProjects, loadDirectorState, storyboardHash, updateDirectorState } from '../../modules/director/store';
import { createVoiceProvider } from '../../modules/director/voice';
import { enqueue } from '../../modules/pipeline/queue';
import { readJson, writeJson } from '../../modules/projects/store';
import { createCreativeStack, prepareProjectTimeline } from '../../modules/director/pipeline';
import type { SceneRegenerator } from '../../modules/director/creative/storyboard';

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
const VOICE_SAMPLE = { es: 'Así sonará la narración de tu video.', en: 'This is how your video narration will sound.' } as const;

const previews = new Map<string, ReturnType<typeof prepareProjectTimeline>>();

const PreviewSchema = z.object({ voice: z.string().min(1).max(80), speed: z.number().min(0.8).max(1.25).default(1), language: z.enum(['es', 'en']).default('es') });

function zodMessage(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join('.') || 'petición'}: ${i.message}`).join(' · ');
}

export async function handleDirector(req: http.IncomingMessage, res: http.ServerResponse, parts: string[], h: Helpers): Promise<void> {
  const method = req.method ?? 'GET';

  if (parts[2] === 'options' && method === 'GET') {
    let voices: Array<{ id: string; name: string; locale: string }> = [];
    let ttsError: string | null = null;
    try {
      voices = await createVoiceProvider().listVoices();
    } catch (e) {
      ttsError = (e as Error).message;
    }
    const tts = ttsError ? null : createVoiceProvider();
    return h.json(res, 200, {
      formats: [
        { id: '9:16', name: 'Vertical', detail: '1080 × 1920 · Reels, Shorts, TikTok' },
        { id: '1:1', name: 'Cuadrado', detail: '1080 × 1080 · feed' },
        { id: '16:9', name: 'Horizontal', detail: '1920 × 1080 · YouTube' },
      ],
      durations: [15, 30, 45, 60],
      styles: [
        ...Object.values(STYLES).map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          available: true,
          palette: s.palette,
          look: { display: s.fonts.display, displayWeight: s.fonts.displayWeight, transform: s.type.transform, tracking: s.type.tracking, emphasis: s.type.emphasis, captions: s.captions, label: s.fonts.label, radius: s.radius },
        })),
      ],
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
      defaultVoice: { es: tts?.defaultVoice('es') ?? null, en: tts?.defaultVoice('en') ?? null },
      ttsError,
      creative: hasAnthropicCredentials() && process.env.DIRECTOR_LLM !== 'offline' ? { provider: 'claude', model: process.env.DIRECTOR_MODEL?.trim() || 'claude-opus-5-5' } : { provider: 'offline', model: null },
      musicTracks: loadMusicLibrary().tracks.filter((t) => !t.testOnly).length,
      stock: Boolean(ENV.stockProvider === 'pexels' ? ENV.pexelsApiKey : ENV.pixabayApiKey),
      defaults: VideoRequestSchema.parse({ prompt: 'valores por defecto' }),
    });
  }

  if (parts[2] === 'voice-preview' && method === 'POST') {
    const body = PreviewSchema.safeParse(await h.readBody(req));
    if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
    const tts = createVoiceProvider();
    const voices = await tts.listVoices();
    if (!voices.some((v) => v.id === body.data.voice)) return h.json(res, 400, { error: 'Voz no disponible' });
    const clip = await tts.synthesize(VOICE_SAMPLE[body.data.language], { voice: body.data.voice, speed: body.data.speed });
    const key = crypto.createHash('sha1').update(JSON.stringify(body.data)).digest('hex').slice(0, 16);
    const file = path.join(PATHS.cache, 'tts-preview', `${key}.wav`);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeWav(file, { sampleRate: clip.sampleRate, channels: [clip.samples] });
    }
    return h.streamFile(req, res, file, 'audio/wav');
  }

  if (parts[2] === 'projects' && !parts[3]) {
    if (method === 'GET') return h.json(res, 200, listDirectorProjects());
    if (method === 'POST') {
      const body = VideoRequestSchema.safeParse(await h.readBody(req));
      if (!body.success) return h.json(res, 400, { error: zodMessage(body.error) });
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
        report: read(p.report),
      });
    }
    if (parts[4] === 'video' && method === 'GET') {
      if (!state.result || !fs.existsSync(state.result.file)) return h.json(res, 404, { error: 'Sin video' });
      return h.streamFile(req, res, state.result.file, 'video/mp4');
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
      updateDirectorState(id, { status: 'queued', progress: 0, detail: 'En cola', error: null });
      enqueue(`${DIRECTOR_JOB_PREFIX}${id}`);
      return h.json(res, 200, { ok: true });
    }
    const busy = state.status === 'processing' || state.status === 'queued';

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
    if (parts[4] === 'files' && parts.length > 5 && method === 'GET') {
      const rel = parts.slice(5).map(decodeURIComponent).join('/');
      if (!/^(assets\/[\w.-]+|audio\/voice\.wav)$/.test(rel)) return h.json(res, 404, { error: 'No encontrado' });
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
