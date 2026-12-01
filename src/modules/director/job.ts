import fs from 'node:fs';
import { FORMATS, VideoRequestSchema } from '../../shared/storyboard';
import { readJson } from '../projects/store';
import { runDirector, type CreativeStack, type DirectorResult } from './pipeline';
import { directorPaths, emitDirector, loadDirectorState, storyboardHash, updateDirectorState } from './store';

/**
 * Ejecuta un proyecto del Director como trabajo de la cola: mantiene state.json al día
 * y publica el progreso real en el bus de eventos (SSE de la interfaz).
 */
export async function runDirectorJob(id: string, opts: { creative?: CreativeStack; draft?: boolean; onProgress?: (f: number, d: string) => void; onInfo?: (m: string) => void } = {}): Promise<DirectorResult> {
  const warnings: string[] = [];
  updateDirectorState(id, { status: 'processing', progress: 0, detail: 'Iniciando', error: null, warnings: [] });
  let lastWrite = 0;
  let lastDetail = '';
  const onProgress = (f: number, detail: string) => {
    opts.onProgress?.(f, detail);
    emitDirector({ projectId: id, kind: 'progress', progress: f, detail });
    const now = Date.now();
    // state.json se escribe como mucho una vez por segundo (o al cambiar de etapa)
    if (detail.split(':')[0] !== lastDetail || now - lastWrite > 1000) {
      lastWrite = now;
      lastDetail = detail.split(':')[0]!;
      updateDirectorState(id, { progress: f, detail });
    }
  };
  const onInfo = (m: string) => {
    opts.onInfo?.(m);
    const warn = m.startsWith('⚠');
    if (warn) warnings.push(m.replace(/^⚠\s*/, ''));
    emitDirector({ projectId: id, kind: 'log', level: warn ? 'warn' : 'info', message: m.replace(/^⚠\s*/, '') });
  };
  try {
    const r = await runDirector({ id, creative: opts.creative, draft: opts.draft, onProgress, onInfo });
    if (opts.draft) {
      // El borrador no sustituye al resultado final ni marca el storyboard como renderizado
      updateDirectorState(id, { status: 'done', progress: 1, detail: 'Borrador listo', error: null, warnings: r.warnings, lastRender: r.segments, draft: { file: r.file, durationSec: r.durationSec, voice: r.voice ?? '', finishedAt: new Date().toISOString() } });
      emitDirector({ projectId: id, kind: 'done', message: r.file });
      return r;
    }
    const req = VideoRequestSchema.parse(readJson(directorPaths(id).request));
    const { width, height } = FORMATS[req.format];
    updateDirectorState(id, {
      status: r.ok ? 'done' : 'failed',
      title: r.storyboard.title,
      progress: 1,
      detail: r.ok ? 'Listo' : 'La verificación del video falló',
      error: r.ok ? null : r.warnings.filter((w) => w.startsWith('Verificación')).join(' · '),
      warnings: r.warnings,
      lastRender: r.segments,
      edited: false,
      renderedStoryboard: storyboardHash(directorPaths(id).storyboard) ?? undefined,
      result: { file: r.file, srt: r.srt, durationSec: r.durationSec, sizeBytes: fs.statSync(r.file).size, width, height, finishedAt: new Date().toISOString() },
    });
    emitDirector({ projectId: id, kind: r.ok ? 'done' : 'failed', message: r.file });
    return r;
  } catch (e) {
    const msg = (e as Error).message;
    const state = loadDirectorState(id);
    updateDirectorState(id, { status: 'failed', error: msg, warnings: [...state.warnings, ...warnings] });
    emitDirector({ projectId: id, kind: 'failed', message: msg });
    throw e;
  }
}
