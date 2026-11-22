import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from '../../shared/paths';
import { createLogger } from '../../shared/logger';
import { getDb, nowIso } from '../database/db';
import { discoverInputs } from '../ingestion/ingest';
import { isSupportedVideo } from '../ingestion/probe';
import { createProject, loadProject, updateProject } from '../projects/store';
import { enqueue, type Job } from './queue';

const log = createLogger('watch');

interface Seen {
  size: number;
  mtime: number;
  stableCount: number;
}

/** Tamaño total y mtime más reciente de un archivo o carpeta (tomas múltiples). */
function snapshot(p: string): { size: number; mtime: number } {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return { size: st.size, mtime: st.mtimeMs };
  let size = 0;
  let mtime = st.mtimeMs;
  for (const f of fs.readdirSync(p)) {
    const s = fs.statSync(path.join(p, f));
    size += s.size;
    mtime = Math.max(mtime, s.mtimeMs);
  }
  return { size, mtime };
}

function uniqueDest(dir: string, name: string): string {
  let dest = path.join(dir, name);
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let i = 2;
  while (fs.existsSync(dest)) dest = path.join(dir, `${base}-${i++}${ext}`);
  return dest;
}

/**
 * Observa videos/pendientes:
 *  - Un archivo MP4/MOV/M4V = un proyecto. Un .md/.txt con el mismo nombre = guion.
 *  - Una carpeta = varias tomas de un mismo video (ordenadas por nombre) + guion opcional.
 * Un elemento solo se procesa cuando su tamaño deja de cambiar (copia terminada).
 * Los originales se MUEVEN (no se modifican) a procesando/ y después a terminados/.
 */
export function startWatcher(opts: { inbox?: string; pollMs?: number; stableChecks?: number; settings?: unknown } = {}) {
  const inbox = opts.inbox ?? PATHS.inbox;
  const pollMs = opts.pollMs ?? 3000;
  const stableChecks = opts.stableChecks ?? 2;
  const seen = new Map<string, Seen>();
  fs.mkdirSync(inbox, { recursive: true });
  fs.mkdirSync(PATHS.processing, { recursive: true });

  const tick = () => {
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(inbox).filter((f) => !f.startsWith('.'));
    } catch {
      return;
    }
    for (const name of entries) {
      const full = path.join(inbox, name);
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      const isDir = st.isDirectory();
      if (!isDir && !isSupportedVideo(name)) continue; // guiones sueltos se recogen con su video
      const snap = snapshot(full);
      const prev = seen.get(full);
      if (!prev || prev.size !== snap.size || prev.mtime !== snap.mtime) {
        seen.set(full, { ...snap, stableCount: 0 });
        continue;
      }
      prev.stableCount++;
      if (prev.stableCount < stableChecks || Date.now() - snap.mtime < 3000 || snap.size === 0) continue;
      seen.delete(full);
      try {
        handleReady(full, isDir, opts.settings);
      } catch (e) {
        log.error(`No se pudo encolar ${name}: ${(e as Error).message}`);
      }
    }
  };

  const handleReady = (full: string, isDir: boolean, settings: unknown) => {
    const name = path.basename(full);
    const fingerprint = `${name}:${snapshot(full).size}`;
    const db = getDb();
    const dup = db.prepare('SELECT project_id FROM processed_inputs WHERE fingerprint = ?').get(fingerprint) as { project_id: string } | undefined;
    if (dup) {
      log.warn(`${name} ya fue procesado (proyecto ${dup.project_id}); se ignora para evitar renders duplicados.`);
      const dest = uniqueDest(PATHS.done, name);
      fs.mkdirSync(PATHS.done, { recursive: true });
      fs.renameSync(full, dest);
      return;
    }
    // Mover a procesando/
    let videos: string[];
    let script: string | null = null;
    const dest = uniqueDest(PATHS.processing, name);
    if (isDir) {
      fs.renameSync(full, dest);
      const found = discoverInputs(dest);
      videos = found.videos;
      script = found.script;
      if (videos.length === 0) {
        log.warn(`La carpeta ${name} no contiene videos compatibles.`);
        return;
      }
    } else {
      // Guion asociado: mismo nombre base con .md o .txt
      const base = name.replace(/\.[^.]+$/, '');
      const scriptSrc = ['.md', '.txt'].map((e) => path.join(path.dirname(full), base + e)).find((f) => fs.existsSync(f));
      fs.renameSync(full, dest);
      videos = [dest];
      if (scriptSrc) {
        script = uniqueDest(PATHS.processing, path.basename(scriptSrc));
        fs.renameSync(scriptSrc, script);
      }
    }
    const projectName = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    const project = createProject({ name: projectName, files: videos, scriptPath: script, settings });
    db.prepare('INSERT OR REPLACE INTO processed_inputs (fingerprint, project_id, created_at) VALUES (?, ?, ?)').run(fingerprint, project.id, nowIso());
    fs.writeFileSync(path.join(PATHS.projects, project.id, 'inbox-item.json'), JSON.stringify({ processingPath: dest, isDir, script }, null, 2));
    enqueue(project.id);
    log.info(`Nuevo proyecto ${project.id} desde ${name}${script ? ' (con guion)' : ''}`);
  };

  const timer = setInterval(tick, pollMs);
  tick();
  return { stop: () => clearInterval(timer), tick };
}

/** Al terminar un trabajo exitoso: procesando/ → terminados/ (y actualiza rutas en project.json). */
export function moveInboxItemToDone(job: Job, ok: boolean): void {
  if (!ok) return;
  const marker = path.join(PATHS.projects, job.project_id, 'inbox-item.json');
  if (!fs.existsSync(marker)) return;
  const info = JSON.parse(fs.readFileSync(marker, 'utf8')) as { processingPath: string; isDir: boolean; script: string | null; donePath?: string };
  if (info.donePath || !fs.existsSync(info.processingPath)) return;
  fs.mkdirSync(PATHS.done, { recursive: true });
  const dest = uniqueDest(PATHS.done, path.basename(info.processingPath));
  fs.renameSync(info.processingPath, dest);
  let scriptDest: string | null = null;
  if (info.script && !info.isDir && fs.existsSync(info.script)) {
    scriptDest = uniqueDest(PATHS.done, path.basename(info.script));
    fs.renameSync(info.script, scriptDest);
  }
  updateProject(job.project_id, (p) => {
    p.sources = p.sources.map((s) => ({ ...s, originalPath: info.isDir ? path.join(dest, s.fileName) : dest }));
    if (p.script && scriptDest) p.script.path = scriptDest;
  });
  fs.writeFileSync(marker, JSON.stringify({ ...info, donePath: dest }, null, 2));
  void loadProject;
}
