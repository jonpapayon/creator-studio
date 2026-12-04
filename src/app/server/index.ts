#!/usr/bin/env node
/**
 * Interfaz local de Creator Studio.
 *   npm run app              → http://127.0.0.1:4321
 *   npm run app -- --watch   → además observa videos/pendientes
 * Solo escucha en 127.0.0.1 (no expuesto a la red).
 */
import { posterFor } from './poster';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ENV, whisperModelPath } from '../../shared/env';
import { bus, type PipelineEvent } from '../../shared/events';
import { PATHS, projectPaths } from '../../shared/paths';
import { STAGES, type StageName } from '../../shared/schemas';
import { FACE_DETECT_BIN } from '../../modules/analysis/faces';
import { loadMusicLibrary } from '../../modules/audio/music';
import { isSupportedVideo } from '../../modules/ingestion/probe';
import { sortTakes } from '../../modules/ingestion/ingest';
import { enqueue, listJobs, startWorker } from '../../modules/pipeline/queue';
import { codeIsStale, markCodeLoaded } from '../../shared/code-version';
import { moveInboxItemToDone, startWatcher } from '../../modules/pipeline/watcher';
import { createProject, listProjects, loadProject, projectDir, slugify } from '../../modules/projects/store';
import { handleDirector } from './director-routes';

const UPLOADS = path.join(PATHS.processing, '_subidas');
const lastProgress = new Map<string, Extract<PipelineEvent, { type: 'progress' }>>();

function json(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req: http.IncomingMessage, limit = 2_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('Cuerpo demasiado grande');
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function streamFile(req: http.IncomingMessage, res: http.ServerResponse, file: string, type: string) {
  const size = fs.statSync(file).size;
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size });
    fs.createReadStream(file).pipe(res);
  }
}

function health() {
  const music = loadMusicLibrary();
  return {
    stockProvider: ENV.stockProvider,
    stock: Boolean(ENV.stockProvider === 'pexels' ? ENV.pexelsApiKey : ENV.pixabayApiKey),
    whisper: fs.existsSync(ENV.whisperCli) && fs.existsSync(whisperModelPath()),
    whisperModel: ENV.whisperModel,
    faceDetector: fs.existsSync(FACE_DETECT_BIN),
    musicTracks: music.tracks.filter((t) => !t.testOnly).length,
    defaultProfile: ENV.renderProfile,
    /** El código cambió desde que arrancó el servidor: hay que reiniciarlo. */
    staleCode: codeIsStale(),
    queueWorker: worker.active,
  };
}

function projectSummary(id: string) {
  const p = loadProject(id);
  const pp = projectPaths(projectDir(id));
  let description: string | null = null;
  let edlSummary: Record<string, number> | null = null;
  if (p.result) {
    const d = path.join(p.result.exportDir, 'descripcion.txt');
    if (fs.existsSync(d)) description = fs.readFileSync(d, 'utf8');
  }
  if (fs.existsSync(pp.edl)) {
    const e = JSON.parse(fs.readFileSync(pp.edl, 'utf8'));
    edlSummary = { camera: e.camera.length, broll: e.broll.length, graphics: e.graphics.length, subtitles: e.subtitles.cues.length, duration: e.output.durationSec, removed: e.video.removed.length };
  }
  const progress = Object.fromEntries([...lastProgress.entries()].filter(([k]) => k.startsWith(id + '|')).map(([k, v]) => [k.split('|')[1], { progress: v.progress, detail: v.detail }]));
  return { ...p, description, edlSummary, progress };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (parts[0] === 'api') {
      // ---------- Eventos en tiempo real (SSE) ----------
      if (parts[1] === 'events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        const off = bus.onEvent((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
        const ping = setInterval(() => res.write(': ping\n\n'), 15000);
        req.on('close', () => {
          off();
          clearInterval(ping);
        });
        return;
      }
      if (parts[1] === 'health') return json(res, 200, health());
      if (parts[1] === 'director') return await handleDirector(req, res, parts, { json, readBody, streamFile });
      if (parts[1] === 'jobs') return json(res, 200, listJobs(30));
      if (parts[1] === 'inbox' && req.method === 'GET') {
        fs.mkdirSync(PATHS.inbox, { recursive: true });
        const files = fs.readdirSync(PATHS.inbox).filter((f) => isSupportedVideo(f)).map((f) => ({ name: f, size: fs.statSync(path.join(PATHS.inbox, f)).size }));
        return json(res, 200, files);
      }
      // ---------- Subida de archivos (cuerpo binario, sin librerías) ----------
      if (parts[1] === 'uploads' && req.method === 'POST') {
        const name = path.basename(url.searchParams.get('name') ?? 'video.mp4');
        if (!isSupportedVideo(name)) return json(res, 400, { error: 'Formato no soportado (MP4, MOV, M4V).' });
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const dir = path.join(UPLOADS, id);
        fs.mkdirSync(dir, { recursive: true });
        const dest = path.join(dir, name);
        await pipeline(req, fs.createWriteStream(dest));
        return json(res, 200, { id, name, path: dest, size: fs.statSync(dest).size });
      }
      if (parts[1] === 'projects' && !parts[2]) {
        if (req.method === 'GET') return json(res, 200, listProjects().map((p) => ({ id: p.id, name: p.name, status: p.status, createdAt: p.createdAt, error: p.error, result: p.result, stages: p.stages })));
        if (req.method === 'POST') {
          const body = (await readBody(req)) as { name?: string; uploads?: string[]; inbox?: string[]; script?: string; style?: string; profile?: string; music?: boolean; broll?: boolean; brand?: string };
          const files: string[] = [];
          for (const u of body.uploads ?? []) {
            const dir = path.join(UPLOADS, path.basename(u));
            if (fs.existsSync(dir)) files.push(...fs.readdirSync(dir).filter(isSupportedVideo).map((f) => path.join(dir, f)));
          }
          for (const n of body.inbox ?? []) {
            const f = path.join(PATHS.inbox, path.basename(n));
            if (fs.existsSync(f)) files.push(f);
          }
          if (!files.length) return json(res, 400, { error: 'Selecciona al menos un video.' });
          const name = (body.name ?? '').trim() || path.basename(files[0]!).replace(/\.[^.]+$/, '');
          let scriptPath: string | null = null;
          if (body.script?.trim()) {
            scriptPath = path.join(UPLOADS, `guion-${slugify(name)}-${Date.now()}.md`);
            fs.mkdirSync(UPLOADS, { recursive: true });
            fs.writeFileSync(scriptPath, body.script);
          }
          const settings: Record<string, unknown> = {};
          if (body.style) settings.subtitles = { style: body.style };
          if (body.profile) settings.output = { profile: body.profile };
          if (body.music === false) settings.audio = { music: false };
          if (body.broll === false) settings.broll = { enabled: false };
          // Identidad visual: marca propia o el sistema de diseño de un estilo del Director («style:<id>»)
          if (body.brand && /^(style:[a-z-]+|[a-z0-9-]+)$/.test(body.brand)) settings.brand = body.brand;
          const project = createProject({ name, files: sortTakes(files), scriptPath, settings });
          enqueue(project.id);
          return json(res, 201, { id: project.id });
        }
      }
      if (parts[1] === 'projects' && parts[2]) {
        const id = parts[2];
        projectDir(id); // valida el id
        if (!parts[3] && req.method === 'GET') return json(res, 200, projectSummary(id));
        if (parts[3] === 'reprocess' && req.method === 'POST') {
          const body = (await readBody(req)) as { fromStage?: string };
          const from = STAGES.includes(body.fromStage as StageName) ? (body.fromStage as StageName) : 'editorial';
          return json(res, 200, enqueue(id, from));
        }
        if (parts[3] === 'video') {
          const p = loadProject(id);
          if (!p.result || !fs.existsSync(p.result.file)) return json(res, 404, { error: 'Sin video' });
          return streamFile(req, res, p.result.file, 'video/mp4');
        }
        if (parts[3] === 'poster') {
          const p = loadProject(id);
          const poster = p.result ? await posterFor(p.result.file) : null;
          if (!poster) return json(res, 404, { error: 'Sin miniatura' });
          res.setHeader('Cache-Control', 'private, max-age=300');
          return streamFile(req, res, poster, 'image/jpeg');
        }
        if (parts[3] === 'open-folder' && req.method === 'POST') {
          const p = loadProject(id);
          const dir = p.result?.exportDir ?? projectDir(id);
          execFile('open', [dir]);
          return json(res, 200, { ok: true, dir });
        }
        if (parts[3] === 'credits') {
          const p = loadProject(id);
          const f = p.result ? path.join(p.result.exportDir, 'creditos.txt') : null;
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end(f && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : 'Sin créditos todavía.');
        }
      }
      return json(res, 404, { error: 'No encontrado' });
    }
    // ---------- Archivos estáticos de la interfaz ----------
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    for (const base of [PATHS.webDist, PATHS.publicDir]) {
      const file = path.resolve(base, rel);
      if (file.startsWith(base) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const ext = path.extname(file);
        const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }[ext] ?? 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': type });
        return fs.createReadStream(file).pipe(res);
      }
    }
    const index = path.join(PATHS.webDist, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(index).pipe(res);
    }
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('La interfaz no está compilada. Ejecuta: npm run app:build');
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
});

bus.onEvent((e) => {
  if (e.type === 'progress') lastProgress.set(`${e.projectId}|${e.stage}`, e);
  if (e.type === 'stage-start') lastProgress.delete(`${e.projectId}|${e.stage}`);
});

const watchFolder = process.argv.includes('--watch');
markCodeLoaded();
const worker = startWorker({ onJobDone: moveInboxItemToDone });
const watcher = watchFolder ? startWatcher() : null;
server.listen(ENV.appPort, '127.0.0.1', () => {
  console.log(`Creator Studio → http://127.0.0.1:${ENV.appPort}`);
  if (!worker.active) console.log('Aviso: otro proceso está procesando la cola (los trabajos se encolan y se procesan allí).');
  if (watcher) console.log(`Observando ${PATHS.inbox}`);
});
const shutdown = () => {
  watcher?.stop();
  void worker.stop();
  server.close();
  setTimeout(() => process.exit(0), 300);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
