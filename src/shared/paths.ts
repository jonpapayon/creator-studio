import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raíz del repositorio (independiente del cwd). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PATHS = {
  root: ROOT,
  projects: path.join(ROOT, 'projects'),
  inbox: path.join(ROOT, 'videos', 'pendientes'),
  processing: path.join(ROOT, 'videos', 'procesando'),
  done: path.join(ROOT, 'videos', 'terminados'),
  exports: path.join(ROOT, 'exports'),
  database: path.join(ROOT, 'database'),
  cache: path.join(ROOT, 'cache'),
  stockCache: path.join(ROOT, 'cache', 'stock'),
  models: path.join(ROOT, 'models'),
  vendor: path.join(ROOT, 'vendor'),
  bin: path.join(ROOT, 'bin'),
  musicLibrary: path.join(ROOT, 'library', 'music'),
  brands: path.join(ROOT, 'config', 'brands'),
  defaults: path.join(ROOT, 'config', 'defaults.json'),
  remotionEntry: path.join(ROOT, 'src', 'remotion', 'index.ts'),
  publicDir: path.join(ROOT, 'public'),
  webDist: path.join(ROOT, 'dist', 'web'),
} as const;

/** Estructura interna de cada proyecto. */
export function projectPaths(projectDir: string) {
  return {
    dir: projectDir,
    projectJson: path.join(projectDir, 'project.json'),
    source: path.join(projectDir, 'source'),
    work: path.join(projectDir, 'work'),
    mezzanine: path.join(projectDir, 'work', 'mezzanine.mov'),
    proxy: path.join(projectDir, 'work', 'proxy.mp4'),
    analysisWav: path.join(projectDir, 'work', 'audio-16k.wav'),
    sourceWav: path.join(projectDir, 'work', 'audio-48k.wav'),
    analysis: path.join(projectDir, 'analysis'),
    probe: path.join(projectDir, 'analysis', 'probe.json'),
    silences: path.join(projectDir, 'analysis', 'silences.json'),
    faces: path.join(projectDir, 'analysis', 'faces.json'),
    transcript: path.join(projectDir, 'transcript'),
    whisperRaw: path.join(projectDir, 'transcript', 'whisper.raw.json'),
    transcriptRaw: path.join(projectDir, 'transcript', 'transcript.raw.json'),
    transcriptFinal: path.join(projectDir, 'transcript', 'transcript.json'),
    srtSource: path.join(projectDir, 'transcript', 'source.srt'),
    edit: path.join(projectDir, 'edit'),
    analysisReport: path.join(projectDir, 'edit', 'editorial-analysis.json'),
    stockPlan: path.join(projectDir, 'edit', 'stock-plan.json'),
    edl: path.join(projectDir, 'edit', 'edit-decision-list.json'),
    audio: path.join(projectDir, 'audio'),
    voiceWav: path.join(projectDir, 'audio', 'voice.wav'),
    finalWav: path.join(projectDir, 'audio', 'final-mix.wav'),
    render: path.join(projectDir, 'render'),
    renderVideo: path.join(projectDir, 'render', 'video-only.mp4'),
    renderMuxed: path.join(projectDir, 'render', 'final.mp4'),
    logs: path.join(projectDir, 'logs'),
    stock: path.join(projectDir, 'stock'),
  };
}

export type ProjectPaths = ReturnType<typeof projectPaths>;
