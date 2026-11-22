import fs from 'node:fs';
import path from 'node:path';
import { PATHS, projectPaths } from '../../shared/paths';
import {
  EditSettingsSchema,
  ProjectSchema,
  STAGES,
  type EditSettings,
  type Project,
  type StageName,
  type StageState,
} from '../../shared/schemas';

/** Convierte un nombre en un identificador de carpeta seguro y legible. */
export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'proyecto'
  );
}

function uniqueId(name: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const base = `${date}-${slugify(name)}`;
  let id = base;
  let n = 2;
  while (fs.existsSync(path.join(PATHS.projects, id))) id = `${base}-${n++}`;
  return id;
}

function deepMerge<T>(base: T, over: unknown): T {
  if (typeof base !== 'object' || base === null || typeof over !== 'object' || over === null) {
    return (over ?? base) as T;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    if (k.startsWith('$')) continue;
    const b = out[k];
    out[k] =
      typeof v === 'object' && v !== null && !Array.isArray(v) && typeof b === 'object' && b !== null
        ? deepMerge(b, v)
        : v;
  }
  return out as T;
}

/** Configuración por defecto = esquema + config/defaults.json + overrides. */
export function resolveSettings(overrides: unknown = {}): EditSettings {
  let defaults: unknown = {};
  if (fs.existsSync(PATHS.defaults)) defaults = JSON.parse(fs.readFileSync(PATHS.defaults, 'utf8'));
  return EditSettingsSchema.parse(deepMerge(deepMerge({}, defaults), overrides));
}

export interface CreateProjectInput {
  name: string;
  files: string[];
  scriptPath?: string | null;
  settings?: unknown;
}

export function createProject(input: CreateProjectInput): Project {
  const id = uniqueId(input.name);
  const p = projectPaths(path.join(PATHS.projects, id));
  fs.mkdirSync(p.dir, { recursive: true });
  const now = new Date().toISOString();
  const script =
    input.scriptPath && fs.existsSync(input.scriptPath)
      ? { path: input.scriptPath, text: fs.readFileSync(input.scriptPath, 'utf8') }
      : null;
  const stages: Record<string, StageState> = {};
  for (const s of STAGES) stages[s] = { status: 'pending', warnings: [] };
  const project: Project = ProjectSchema.parse({
    id,
    name: input.name,
    createdAt: now,
    updatedAt: now,
    status: 'queued',
    script,
    sources: input.files.map((f) => ({
      originalPath: path.resolve(f),
      fileName: path.basename(f),
      sizeBytes: fs.statSync(f).size,
    })),
    settings: resolveSettings(input.settings),
    stages,
  });
  saveProject(project);
  return project;
}

export function projectDir(id: string): string {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`ID de proyecto inválido: ${id}`);
  return path.join(PATHS.projects, id);
}

export function loadProject(id: string): Project {
  const file = projectPaths(projectDir(id)).projectJson;
  return ProjectSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** Escritura atómica (tmp + rename) para no corromper project.json si se interrumpe. */
export function saveProject(project: Project): void {
  const file = projectPaths(projectDir(project.id)).projectJson;
  project.updatedAt = new Date().toISOString();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(project, null, 2));
  fs.renameSync(tmp, file);
}

export function updateProject(id: string, fn: (p: Project) => void): Project {
  const p = loadProject(id);
  fn(p);
  saveProject(p);
  return p;
}

export function setStage(id: string, stage: StageName, patch: Partial<StageState>): Project {
  return updateProject(id, (p) => {
    const prev = p.stages[stage] ?? { status: 'pending', warnings: [] };
    p.stages[stage] = { ...prev, ...patch, warnings: patch.warnings ?? prev.warnings };
  });
}

export function listProjects(): Project[] {
  if (!fs.existsSync(PATHS.projects)) return [];
  return fs
    .readdirSync(PATHS.projects)
    .filter((d) => fs.existsSync(path.join(PATHS.projects, d, 'project.json')))
    .map((d) => {
      try {
        return loadProject(d);
      } catch {
        return null;
      }
    })
    .filter((p): p is Project => p !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Escribe JSON de forma atómica. */
export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}
