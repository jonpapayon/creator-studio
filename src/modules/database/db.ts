import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PATHS } from '../../shared/paths';

/**
 * SQLite nativo de Node (node:sqlite): sin módulos nativos que compilar.
 * Una sola base local para cola de trabajos y registro de recursos de stock.
 */
let db: DatabaseSync | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','cancelled')),
  stage TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  worker_pid INTEGER,
  heartbeat_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_active_project ON jobs(project_id) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS stock_assets (
  provider TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  author TEXT NOT NULL,
  author_url TEXT,
  source_url TEXT NOT NULL,
  download_url TEXT NOT NULL,
  local_path TEXT,
  width INTEGER,
  height INTEGER,
  duration REAL,
  description TEXT,
  license TEXT NOT NULL,
  downloaded_at TEXT,
  PRIMARY KEY (provider, asset_id)
);

CREATE TABLE IF NOT EXISTS stock_usage (
  provider TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  concept TEXT,
  used_at TEXT NOT NULL,
  PRIMARY KEY (provider, asset_id, project_id)
);

CREATE TABLE IF NOT EXISTS search_cache (
  key TEXT PRIMARY KEY,
  response TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_inputs (
  fingerprint TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function getDb(file = path.join(PATHS.database, 'creator-studio.sqlite')): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

/** Para pruebas: abre una base aislada. */
export function openDb(file: string): DatabaseSync {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec(SCHEMA);
  return d;
}

export function setDbForTests(d: DatabaseSync | null): void {
  db = d;
}

export const nowIso = () => new Date().toISOString();
