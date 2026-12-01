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
  staleCode?: boolean;
  queueWorker?: boolean;
}

/* ---------------------------- AI Video Director ---------------------------- */

export type VideoFormat = '9:16' | '1:1' | '16:9';
export type Intensity = 'low' | 'medium' | 'high';
export type Composition = import('../../../shared/storyboard').CompositionType;
export type QualityReport = import('../../../shared/quality').QualityReport;
export type VoiceStyle = import('../../../shared/narration').VoiceStyle;
export type Layer = import('../../../shared/storyboard').Layer;
export type Motif = import('../../../shared/storyboard').Motif;
export type NarrationSegment = import('../../../shared/narration').NarrationSegment;
export type VoiceEntry = import('../../../modules/director/narration/providers').VoiceEntry;
export interface VoiceSample {
  audio: string;
  durationSec: number;
  segments: NarrationSegment[];
  prosody: { withinStd: number; wordsPerSec: number; f0Hz: number | null };
  generatedMs: number;
  cost: number | null;
  text: string;
}

export interface VideoRequest {
  prompt: string;
  format: VideoFormat;
  durationSec: number;
  style: string;
  language: 'es' | 'en';
  voice: string | null;
  voiceSpeed: number;
  voiceStyle: VoiceStyle;
  allowPaid: boolean;
  intensity: Intensity;
  music: boolean;
  musicMode: 'auto' | 'library' | 'synth';
  sfx: boolean;
  sfxVolumeDb: number;
  sfxCues: boolean;
  musicUnderVoiceDb: number;
  subtitles: boolean;
  verbatim: boolean;
  concept?: Concept | null;
}
export type Concept = import('../../../shared/storyboard').Concept;

export interface DirectorOptions {
  formats: Array<{ id: VideoFormat; name: string; detail: string }>;
  durations: number[];
  styles: Array<{ id: string; name: string; description: string; available: boolean; palette: Record<string, string> | null; look?: StyleLook }>;
  intensities: Array<{ id: Intensity; name: string; detail: string }>;
  languages: Array<{ id: 'es' | 'en'; name: string }>;
  voices: VoiceEntry[];
  defaultVoice: { es: string | null; en: string | null };
  ttsError: string | null;
  creative: { provider: 'claude' | 'offline'; model: string | null };
  musicTracks: number;
  stock: boolean;
  defaults: VideoRequest;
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
  lastRender?: { total: number; rendered: number };
  edited?: boolean;
  draft?: { file: string; durationSec: number; voice: string; finishedAt: string } | null;
}

export interface DirectorScene {
  id: string;
  durationSec: number;
  minDurationSec: number | null;
  narration: string;
  onScreenText: string;
  composition: Composition;
  inverted: boolean;
  layers: Layer[];
  cueShift: number;
  voiceTake: number;
  visual: { emphasis: string | null; items: string[]; series: number[]; value: number | null; prefix: string | null; suffix: string | null; label: string | null; source: string | null; assetQuery: string | null };
  camera: string;
  transition: string;
  sfx: string;
}

export interface DirectorDetail {
  state: DirectorState;
  request: VideoRequest;
  brief: { objective: string; audience: string; keyMessage: string; tone: string; hook: string; title: string } | null;
  storyboard: DirectorStoryboard | null;
  quality: QualityReport | null;
  concept: { chosen: Concept; concepts?: Concept[]; recommended?: number; source: 'auto' | 'user' } | null;
  report: { music?: { source: 'library' | 'synth' | 'none'; title: string | null } } | null;
}

export interface DirectorStoryboard {
  version: 1;
  title: string;
  brief: { objective: string; audience: string; keyMessage: string; tone: string };
  hook: string;
  style: string;
  motif?: Motif | null;
  scenes: DirectorScene[];
}

export class ApiError extends Error {
  constructor(message: string, public issues: Array<{ path: Array<string | number>; message: string }> = []) {
    super(message);
  }
}

export interface PreviewData {
  timeline: import('../../../shared/storyboard').DirectorTimeline;
  audio: string;
  baseUrl: string;
  warnings: string[];
}

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const director = {
  options: () => req<DirectorOptions>('/api/director/options'),
  projects: () => req<DirectorState[]>('/api/director/projects'),
  project: (id: string) => req<DirectorDetail>(`/api/director/projects/${id}`),
  create: (body: VideoRequest) => req<{ id: string }>('/api/director/projects', jsonPost(body)),
  run: (id: string, draft = false) => req(`/api/director/projects/${id}/run`, jsonPost({ draft })),
  saveStoryboard: (id: string, storyboard: DirectorStoryboard) =>
    req<{ storyboard: DirectorStoryboard }>(`/api/director/projects/${id}/storyboard`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storyboard }) }),
  regenerate: (id: string, sceneId: string, mode: 'all' | 'visual', instruction: string) =>
    req<{ storyboard: DirectorStoryboard }>(`/api/director/projects/${id}/scenes/${sceneId}/regenerate`, jsonPost({ mode, instruction })),
  waveform: (id: string) => req<{ peaks: number[]; durationSec: number }>(`/api/director/projects/${id}/waveform`),
  preview: (id: string) => req<PreviewData>(`/api/director/projects/${id}/preview`, { method: 'POST' }),
  openFolder: (id: string) => req(`/api/director/projects/${id}/open-folder`, { method: 'POST' }),
  concepts: (body: VideoRequest) => req<{ concepts: Concept[]; recommended: number }>('/api/director/concepts', jsonPost(body)),
  voices: () => req<{ voices: VoiceEntry[]; defaults: { es: string; en: string }; sample: { es: string; en: string } }>('/api/director/voices'),
  voiceSample: (body: { voice: string; speed: number; language: 'es' | 'en'; style: VoiceStyle; text?: string; projectId?: string; allowPaid?: boolean }) => req<VoiceSample>('/api/director/voice-sample', jsonPost(body)),
  regenerateNarration: (id: string, body: { voice: string; voiceSpeed: number; voiceStyle: VoiceStyle; allowPaid: boolean; render?: boolean }) => req<{ ok: true }>(`/api/director/projects/${id}/narration`, jsonPost(body)),
  /** Devuelve una URL de objeto con el WAV de muestra de la voz. */
  async previewVoice(voice: string, speed: number, language: 'es' | 'en', style?: VoiceStyle, allowPaid = false): Promise<string> {
    const r = await fetch('/api/director/voice-preview', jsonPost({ voice, speed, language, style, allowPaid }));
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'No se pudo generar la muestra');
    return URL.createObjectURL(await r.blob());
  },
};

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = data as { error?: string; issues?: ApiError['issues'] };
    throw new ApiError(d.error ?? `Error ${r.status}`, d.issues ?? []);
  }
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
  | { type: 'queue'; queued: number; running: string | null }
  | { type: 'director'; projectId: string; kind: 'progress' | 'log' | 'done' | 'failed'; progress?: number; detail?: string; message?: string; level?: 'info' | 'warn' };

export function subscribe(fn: (e: ServerEvent) => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = (m) => fn(JSON.parse(m.data));
  return () => es.close();
}

export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const fmtSize = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1e6).toFixed(1)} MB`);

export interface StyleLook {
  display: string;
  displayWeight: number;
  transform: 'none' | 'uppercase';
  tracking: number;
  emphasis: 'marker' | 'block' | 'glow' | 'italic';
  captions: 'pill' | 'block' | 'terminal' | 'lower';
  label: string;
  radius: number;
}
