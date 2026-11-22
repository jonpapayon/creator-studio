import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, PATHS } from './paths';

/** Carga .env (sin dependencias). No sobreescribe variables ya definidas. */
function loadDotEnv(): void {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const key = m[1]!;
    let value = m[2] ?? '';
    value = value.replace(/^['"]|['"]$/g, '');
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnv();

const require = createRequire(import.meta.url);

/** Directorio de binarios de FFmpeg incluidos con Remotion (aislados del sistema). */
function remotionBinDir(): string | null {
  try {
    const pkg = `@remotion/compositor-${process.platform}-${process.arch}`;
    return (require(pkg) as { dir: string }).dir;
  } catch {
    return null;
  }
}

function resolveBinary(envName: string, candidates: string[]): string {
  const fromEnv = process.env[envName];
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return candidates[candidates.length - 1] ?? envName.toLowerCase();
}

const rbin = remotionBinDir();

export const ENV = {
  /** Proveedor de stock: pixabay (por defecto) o pexels. */
  stockProvider: (process.env.STOCK_PROVIDER?.trim().toLowerCase() === 'pexels' ? 'pexels' : 'pixabay') as 'pixabay' | 'pexels',
  pixabayApiKey: process.env.PIXABAY_API_KEY?.trim() || null,
  pexelsApiKey: process.env.PEXELS_API_KEY?.trim() || null,
  whisperModel: process.env.WHISPER_MODEL?.trim() || 'base-q5_1',
  whisperThreads: Number(process.env.WHISPER_THREADS || 4),
  renderProfile: (process.env.RENDER_PROFILE?.trim() || 'standard') as 'preview' | 'standard' | 'high',
  appPort: Number(process.env.APP_PORT || 4321),
  ffmpeg: resolveBinary('FFMPEG_PATH', [
    path.join(PATHS.bin, 'ffmpeg'),
    ...(rbin ? [path.join(rbin, 'ffmpeg')] : []),
    'ffmpeg',
  ]),
  ffprobe: resolveBinary('FFPROBE_PATH', [
    path.join(PATHS.bin, 'ffprobe'),
    ...(rbin ? [path.join(rbin, 'ffprobe')] : []),
    'ffprobe',
  ]),
  whisperCli: resolveBinary('WHISPER_CLI_PATH', [
    path.join(PATHS.vendor, 'whisper.cpp', 'build', 'bin', 'whisper-cli'),
    'whisper-cli',
  ]),
  /** Directorio con las dylibs que necesita el ffmpeg de Remotion. */
  ffmpegLibDir: rbin,
};

export function whisperModelPath(model = ENV.whisperModel): string {
  return path.join(PATHS.models, `ggml-${model}.bin`);
}
