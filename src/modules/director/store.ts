import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bus, type DirectorEvent } from '../../shared/events';
import { PATHS } from '../../shared/paths';
import { FORMATS, VideoRequestSchema, type VideoRequest, type VideoRequestInput } from '../../shared/storyboard';
import { readJson, slugify, writeJson } from '../projects/store';

/**
 * Proyectos del AI Video Director: projects/director/<id>/ con artefactos por etapa
 * y un state.json (estado, progreso, resultado) que leen la API y la interfaz.
 */
export const DIRECTOR_ROOT = path.join(PATHS.projects, 'director');
/** Prefijo de los trabajos del Director en la cola común (un solo worker para todo). */
export const DIRECTOR_JOB_PREFIX = 'director:';
/** Render de borrador (voz rápida) en la misma cola. */
export const DIRECTOR_DRAFT_PREFIX = 'director-draft:';

export function directorPaths(id: string) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Id de proyecto no válido');
  const dir = path.join(DIRECTOR_ROOT, id);
  return {
    dir,
    state: path.join(dir, 'state.json'),
    request: path.join(dir, 'request.json'),
    concept: path.join(dir, 'concept.json'),
    direction: path.join(dir, 'direction.json'),
    brief: path.join(dir, 'brief.json'),
    script: path.join(dir, 'script.json'),
    storyboard: path.join(dir, 'storyboard.json'),
    voiceSettings: path.join(dir, 'voice.json'),
    assets: path.join(dir, 'assets.json'),
    timeline: path.join(dir, 'timeline.json'),
    voice: path.join(dir, 'audio', 'voice.wav'),
    report: path.join(dir, 'report.json'),
    quality: path.join(dir, 'quality.json'),
    log: path.join(dir, 'director.log'),
    output: (slug: string) => path.join(dir, 'output', `${slug}.mp4`),
  };
}

export interface DirectorState {
  id: string;
  title: string;
  status: 'queued' | 'processing' | 'done' | 'failed';
  progress: number;
  detail: string;
  error: string | null;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
  result: { file: string; srt: string; durationSec: number; sizeBytes: number; width: number; height: number; finishedAt: string } | null;
  /** Último render: escenas renderizadas frente al total (el resto se reutilizó de la caché). */
  lastRender?: { total: number; rendered: number };
  /** Hay cambios en el storyboard posteriores al último render. */
  edited?: boolean;
  /** Huella del storyboard del último render: si se deshacen los cambios, `edited` vuelve a false. */
  renderedStoryboard?: string;
  /** Último borrador (voz rápida): no sustituye al resultado final. */
  draft?: { file: string; durationSec: number; voice: string; finishedAt: string } | null;
}

/** Título provisional (hasta que el Creative Director proponga uno): corta en palabra completa. */
export function shortTitle(prompt: string, max = 64): string {
  // Primera línea con texto, sin marcas de Markdown ni etiquetas del tipo «VIDEO:»
  const first = prompt.split(/\r?\n/).map((l) => l.replace(/^[#>*\-\s]+|[*_`]+/g, '').replace(/^(video|título|title)\s*:\s*/i, '').trim()).find(Boolean) ?? prompt;
  const clean = first.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean.replace(/[.\s]+$/, '');
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).replace(/[,;:.\s]+$/, '')}…`;
}

export function createDirectorProject(input: VideoRequestInput): { id: string; request: VideoRequest } {
  const request = VideoRequestSchema.parse(input);
  const id = `${new Date().toISOString().slice(0, 10)}-${slugify(request.prompt.slice(0, 40)) || 'video'}-${Math.random().toString(36).slice(2, 6)}`;
  const p = directorPaths(id);
  fs.mkdirSync(p.dir, { recursive: true });
  writeJson(p.request, request);
  const now = new Date().toISOString();
  writeJson(p.state, {
    id,
    title: shortTitle(request.prompt),
    status: 'queued',
    progress: 0,
    detail: 'En cola',
    error: null,
    warnings: [],
    createdAt: now,
    updatedAt: now,
    result: null,
  } satisfies DirectorState);
  return { id, request };
}

export function loadDirectorState(id: string): DirectorState {
  const p = directorPaths(id);
  if (fs.existsSync(p.state)) return readJson<DirectorState>(p.state);
  // Proyectos anteriores a state.json: se reconstruye desde request/report
  if (!fs.existsSync(p.request)) throw new Error(`Proyecto no encontrado: ${id}`);
  const req = readJson<VideoRequest>(p.request);
  const created = fs.statSync(p.request).mtime.toISOString();
  const report = fs.existsSync(p.report) ? readJson<{ file: string; durationSec: number; warnings: string[]; verify: { checks: Array<{ ok: boolean }> } }>(p.report) : null;
  const storyTitle = fs.existsSync(p.storyboard) ? readJson<{ title: string }>(p.storyboard).title : shortTitle(req.prompt);
  const ok = report ? report.verify.checks.every((c) => c.ok) && fs.existsSync(report.file) : false;
  const state: DirectorState = {
    id,
    title: storyTitle,
    status: report ? (ok ? 'done' : 'failed') : 'failed',
    progress: report ? 1 : 0,
    detail: report ? 'Listo' : 'Interrumpido',
    error: report ? null : 'El proceso no terminó',
    warnings: report?.warnings ?? [],
    createdAt: created,
    updatedAt: created,
    result:
      report && ok
        ? { file: report.file, srt: report.file.replace(/\.mp4$/, '.srt'), durationSec: report.durationSec, sizeBytes: fs.statSync(report.file).size, ...FORMATS[req.format], finishedAt: created }
        : null,
  };
  writeJson(p.state, state);
  return state;
}

export function updateDirectorState(id: string, patch: Partial<DirectorState>): DirectorState {
  const p = directorPaths(id);
  const next = { ...loadDirectorState(id), ...patch, updatedAt: new Date().toISOString() };
  writeJson(p.state, next);
  return next;
}

export function listDirectorProjects(): DirectorState[] {
  if (!fs.existsSync(DIRECTOR_ROOT)) return [];
  return fs
    .readdirSync(DIRECTOR_ROOT)
    .filter((d) => fs.existsSync(path.join(DIRECTOR_ROOT, d, 'request.json')))
    .map((d) => {
      try {
        return loadDirectorState(d);
      } catch {
        return null;
      }
    })
    .filter((s): s is DirectorState => s !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function emitDirector(e: Omit<DirectorEvent, 'type'>): void {
  bus.emitEvent({ type: 'director', ...e });
}

/** Huella del contenido del storyboard guardado (para saber si difiere del último render). */
export function storyboardHash(file: string): string | null {
  return fs.existsSync(file) ? crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex') : null;
}
