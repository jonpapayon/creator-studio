import { codeIsStale, markCodeLoaded } from '../../shared/code-version';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bus } from '../../shared/events';
import { PATHS } from '../../shared/paths';
import type { StageName } from '../../shared/schemas';
import { getDb, nowIso } from '../database/db';
import { createLogger } from '../../shared/logger';
import { runPipeline, type PipelineDeps } from './pipeline';
import { runDirectorJob } from '../director/job';
import { DIRECTOR_JOB_PREFIX, DIRECTOR_DRAFT_PREFIX } from '../director/store';

const log = createLogger('cola');

export interface Job {
  id: number;
  project_id: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  stage: string | null;
  attempts: number;
  worker_pid: number | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

/** Encola un proyecto. Si ya hay un trabajo activo para él, no se duplica. */
export function enqueue(projectId: string, fromStage?: StageName): Job {
  const db = getDb();
  const active = db.prepare("SELECT * FROM jobs WHERE project_id = ? AND status IN ('queued','running')").get(projectId) as Job | undefined;
  if (active) return active;
  const now = nowIso();
  db.prepare('INSERT INTO jobs (project_id, status, stage, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(projectId, 'queued', fromStage ?? null, now, now);
  const job = db.prepare('SELECT * FROM jobs WHERE id = last_insert_rowid()').get() as unknown as Job;
  emitQueue();
  return job;
}

export function listJobs(limit = 50): Job[] {
  return getDb().prepare('SELECT * FROM jobs ORDER BY id DESC LIMIT ?').all(limit) as unknown as Job[];
}

export function getJob(id: number): Job | undefined {
  return getDb().prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as Job | undefined;
}

function isAlive(pid: number | null): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Trabajos "running" cuyo proceso murió (corte de luz, cierre) vuelven a la cola y se reanudan. */
export function recoverStaleJobs(): number {
  const db = getDb();
  const running = db.prepare("SELECT * FROM jobs WHERE status = 'running'").all() as unknown as Job[];
  let n = 0;
  for (const j of running) {
    if (!isAlive(j.worker_pid) || j.worker_pid === process.pid) {
      db.prepare("UPDATE jobs SET status = 'queued', worker_pid = NULL, updated_at = ? WHERE id = ?").run(nowIso(), j.id);
      n++;
    }
  }
  return n;
}

function claimNext(): Job | null {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const job = db.prepare("SELECT * FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1").get() as unknown as Job | undefined;
    if (!job) {
      db.exec('COMMIT');
      return null;
    }
    db.prepare("UPDATE jobs SET status = 'running', worker_pid = ?, attempts = attempts + 1, heartbeat_at = ?, updated_at = ? WHERE id = ?").run(process.pid, nowIso(), nowIso(), job.id);
    db.exec('COMMIT');
    return { ...job, status: 'running', worker_pid: process.pid };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function finish(id: number, status: 'done' | 'failed', error: string | null): void {
  getDb().prepare('UPDATE jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(status, error, nowIso(), id);
  emitQueue();
}

function emitQueue(): void {
  const db = getDb();
  const q = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'").get() as { n: number };
  const r = db.prepare("SELECT project_id FROM jobs WHERE status = 'running' LIMIT 1").get() as { project_id: string } | undefined;
  bus.emitEvent({ type: 'queue', queued: q.n, running: r?.project_id ?? null });
}

/* -------------------- Bloqueo de worker único -------------------- */

const LOCK = path.join(PATHS.database, 'worker.lock');

/** Solo un proceso pesado a la vez en el Mac: el primer worker toma el bloqueo. */
export function acquireWorkerLock(): boolean {
  fs.mkdirSync(PATHS.database, { recursive: true });
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
    return true;
  } catch {
    const pid = Number(fs.readFileSync(LOCK, 'utf8').trim());
    if (pid === process.pid) return true;
    if (!isAlive(pid)) {
      fs.writeFileSync(LOCK, String(process.pid));
      return true;
    }
    return false;
  }
}

export function releaseWorkerLock(): void {
  try {
    if (Number(fs.readFileSync(LOCK, 'utf8').trim()) === process.pid) fs.unlinkSync(LOCK);
  } catch {
    /* sin bloqueo */
  }
}

export interface Worker {
  stop(): Promise<void>;
  /** Procesa la cola hasta vaciarla (útil en CLI). */
  drain(): Promise<void>;
  readonly active: boolean;
}

/**
 * Worker secuencial: procesa un proyecto cada vez, con latido periódico
 * para detectar trabajos huérfanos. Los hooks permiten mover archivos al terminar.
 */
export function startWorker(opts: {
  pollMs?: number;
  deps?: PipelineDeps;
  onJobDone?: (job: Job, ok: boolean) => void | Promise<void>;
  continuous?: boolean;
} = {}): Worker {
  const owns = acquireWorkerLock();
  if (!owns) {
    log.info('Otro proceso ya está procesando la cola; este solo encolará trabajos.');
    return { stop: async () => {}, drain: async () => {}, active: false };
  }
  markCodeLoaded();
  let staleWarned = false;
  const recovered = recoverStaleJobs();
  if (recovered) log.info(`${recovered} trabajo(s) interrumpido(s) se reanudarán`);
  let stopped = false;
  let current: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  const runOne = async (): Promise<boolean> => {
    // Código actualizado con el proceso abierto: no se procesa con la versión anterior (los trabajos esperan en la cola)
    if (codeIsStale()) {
      if (!staleWarned) log.warn('El código de Creator Studio cambió desde que arrancó este proceso: reinícialo para procesar la cola con la versión nueva.');
      staleWarned = true;
      return false;
    }
    const job = claimNext();
    if (!job) return false;
    emitQueue();
    const hb = setInterval(() => getDb().prepare('UPDATE jobs SET heartbeat_at = ? WHERE id = ?').run(nowIso(), job.id), 10_000);
    log.info(`Procesando ${job.project_id} (trabajo #${job.id})`);
    // Evita que el Mac entre en reposo por inactividad mientras se procesa (no impide el reposo al cerrar la tapa)
    const awake = process.platform === 'darwin' ? spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }) : null;
    let ok = false;
    try {
      // Mismo worker único para los proyectos de video y los del AI Video Director (sin renders simultáneos)
      if (job.project_id.startsWith(DIRECTOR_JOB_PREFIX)) await runDirectorJob(job.project_id.slice(DIRECTOR_JOB_PREFIX.length));
      else if (job.project_id.startsWith(DIRECTOR_DRAFT_PREFIX)) await runDirectorJob(job.project_id.slice(DIRECTOR_DRAFT_PREFIX.length), { draft: true });
      else await runPipeline(job.project_id, { fromStage: (job.stage as StageName) ?? undefined, deps: opts.deps });
      finish(job.id, 'done', null);
      ok = true;
    } catch (e) {
      finish(job.id, 'failed', (e as Error).message);
      log.error(`Falló ${job.project_id}: ${(e as Error).message}`);
    } finally {
      clearInterval(hb);
      awake?.kill();
      // Liberar memoria entre proyectos (render y PCM grandes)
      if (global.gc) global.gc();
    }
    await opts.onJobDone?.(job, ok);
    return true;
  };

  const drain = async () => {
    while (!stopped && (await runOne())) {
      /* siguiente */
    }
  };

  const loop = () => {
    if (stopped) return;
    current = drain().finally(() => {
      current = null;
      if (!stopped && opts.continuous !== false) timer = setTimeout(loop, opts.pollMs ?? 2000);
    });
  };
  if (opts.continuous !== false) loop();

  const cleanup = () => releaseWorkerLock();
  process.once('exit', cleanup);

  return {
    active: true,
    drain,
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (current) await current;
      releaseWorkerLock();
    },
  };
}
