import os from 'node:os';
import { execFileSync } from 'node:child_process';
import type { RenderProfile } from '../../shared/schemas';

/**
 * Memoria realmente disponible en macOS: páginas libres + inactivas + especulativas
 * (os.freemem() subestima mucho porque macOS usa la RAM libre como caché).
 */
export function availableMemoryBytes(): number {
  if (process.platform !== 'darwin') return os.freemem();
  try {
    const out = execFileSync('vm_stat', { encoding: 'utf8' });
    const pageSize = Number(out.match(/page size of (\d+)/)?.[1] ?? 4096);
    const get = (k: string) => Number(out.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] ?? 0);
    return (get('Pages free') + get('Pages inactive') + get('Pages speculative') + get('Pages purgeable')) * pageSize;
  } catch {
    return os.freemem();
  }
}

export interface RenderPlan {
  profile: RenderProfile;
  concurrency: number;
  crf: number;
  x264Preset: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
  scale: number;
  jpegQuality: number;
  offthreadVideoCacheSizeInBytes: number;
  offthreadVideoThreads: number;
  note: string;
}

/**
 * Perfiles de render. La calidad FINAL (crf, escala) depende solo del perfil elegido;
 * la memoria disponible ajusta únicamente parámetros intermedios (concurrencia, cachés).
 */
export function planRender(profile: RenderProfile, attempt = 0, availBytes = availableMemoryBytes()): RenderPlan {
  const gb = availBytes / 1024 ** 3;
  const cores = os.cpus().length;
  // Con Chrome en modo headless nuevo, concurrencia > 1 se bloqueó de forma intermitente en este Mac
  // (un frame nunca termina). Por defecto 1; RENDER_CONCURRENCY permite subirla bajo tu responsabilidad.
  const maxConc = Math.max(1, Number(process.env.RENDER_CONCURRENCY || 1));
  let concurrency = Math.min(maxConc, gb >= 4 ? Math.max(1, Math.floor(cores / 2)) : gb >= 2.5 ? 2 : 1);
  let cache = gb >= 4 ? 768 : gb >= 2.5 ? 512 : 256;
  let threads = 2;
  // Reintentos: se reduce la carga intermedia, nunca la calidad final.
  if (attempt >= 1) {
    concurrency = 1;
    cache = 192;
    threads = 1;
  }
  const base = {
    preview: { crf: 26, x264Preset: 'veryfast' as const, scale: 0.5, jpegQuality: 75 },
    standard: { crf: 20, x264Preset: 'medium' as const, scale: 1, jpegQuality: 92 },
    high: { crf: 17, x264Preset: 'slow' as const, scale: 1, jpegQuality: 98 },
  }[profile];
  return {
    profile,
    concurrency,
    ...base,
    offthreadVideoCacheSizeInBytes: cache * 1024 * 1024,
    offthreadVideoThreads: threads,
    note: `memoria disponible ${gb.toFixed(1)} GB → concurrencia ${concurrency}, caché ${cache} MB${attempt ? ` (reintento ${attempt}: carga intermedia reducida)` : ''}`,
  };
}

export const MIN_MEMORY_TO_RENDER = 900 * 1024 * 1024;
