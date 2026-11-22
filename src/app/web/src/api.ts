export type StageName = 'import' | 'analysis' | 'transcription' | 'stock' | 'editorial' | 'composition' | 'render' | 'export';

export const STAGES: Array<{ id: StageName; label: string }> = [
  { id: 'import', label: 'Importación' },
  { id: 'analysis', label: 'Análisis' },
  { id: 'transcription', label: 'Transcripción' },
  { id: 'stock', label: 'Búsqueda de recursos' },
  { id: 'editorial', label: 'Plan editorial' },
  { id: 'composition', label: 'Composición' },
  { id: 'render', label: 'Renderizado' },
  { id: 'export', label: 'Exportación' },
];

export interface StageState {
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  startedAt?: string;
  finishedAt?: string;
  message?: string;
  warnings: string[];
}

export interface ProjectResult {
  file: string;
  exportDir: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  sizeBytes: number;
  finishedAt: string;
}

export interface ProjectListItem {
  id: string;
  name: string;
  status: 'queued' | 'processing' | 'done' | 'failed';
  createdAt: string;
  error: string | null;
  result: ProjectResult | null;
  stages: Record<string, StageState>;
}

export interface Credit {
  provider: string;
  assetId: string;
  kind: 'video' | 'photo' | 'music';
  author: string;
  authorUrl?: string;
  sourceUrl: string;
  license: string;
}

export interface ProjectDetail extends ProjectListItem {
  settings: { subtitles: { style: string }; output: { profile: string } };
  sources: Array<{ fileName: string; durationSec?: number; width?: number; height?: number; fps?: number }>;
  credits: Credit[];
  description: string | null;
  edlSummary: Record<string, number> | null;
  progress: Record<string, { progress: number; detail: string }>;
  stock: { used: number; limitations: string[] };
}

export interface Health {
  stockProvider: string;
  stock: boolean;
  whisper: boolean;
  whisperModel: string;
  faceDetector: boolean;
  musicTracks: number;
  defaultProfile: string;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `Error ${r.status}`);
  return data as T;
}

export const api = {
  health: () => req<Health>('/api/health'),
  projects: () => req<ProjectListItem[]>('/api/projects'),
  project: (id: string) => req<ProjectDetail>(`/api/projects/${id}`),
  inbox: () => req<Array<{ name: string; size: number }>>('/api/inbox'),
  create: (body: unknown) => req<{ id: string }>('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  reprocess: (id: string, fromStage: StageName) => req(`/api/projects/${id}/reprocess`, { method: 'POST', body: JSON.stringify({ fromStage }) }),
  openFolder: (id: string) => req(`/api/projects/${id}/open-folder`, { method: 'POST' }),
  /** Subida con progreso real (bytes enviados). */
  upload(file: File, onProgress: (f: number) => void): Promise<{ id: string; name: string }> {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', `/api/uploads?name=${encodeURIComponent(file.name)}`);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => (x.status < 300 ? resolve(JSON.parse(x.responseText)) : reject(new Error(JSON.parse(x.responseText).error ?? 'Error al subir')));
      x.onerror = () => reject(new Error('Error de red al subir'));
      x.send(file);
    });
  },
};

export type ServerEvent =
  | { type: 'stage-start'; projectId: string; stage: StageName }
  | { type: 'progress'; projectId: string; stage: StageName; progress: number; detail: string }
  | { type: 'log'; projectId: string; stage: StageName; level: 'info' | 'warn'; message: string }
  | { type: 'stage-done'; projectId: string; stage: StageName; skipped?: boolean }
  | { type: 'stage-error'; projectId: string; stage: StageName; error: string }
  | { type: 'project-done'; projectId: string; file: string }
  | { type: 'project-failed'; projectId: string; error: string }
  | { type: 'queue'; queued: number; running: string | null };

export function subscribe(fn: (e: ServerEvent) => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = (m) => fn(JSON.parse(m.data));
  return () => es.close();
}

export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const fmtSize = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1e6).toFixed(1)} MB`);
