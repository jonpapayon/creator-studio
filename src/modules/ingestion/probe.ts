import { ffmpeg, ffprobeJson } from '../../shared/exec';

interface FfprobeStream {
  index: number;
  codec_type: 'video' | 'audio' | 'data' | 'subtitle';
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
  color_transfer?: string;
  color_primaries?: string;
  pix_fmt?: string;
  tags?: Record<string, string>;
  side_data_list?: Array<{ side_data_type?: string; rotation?: number }>;
  disposition?: { attached_pic?: number };
}
interface FfprobeOutput {
  streams: FfprobeStream[];
  format: { duration?: string; format_name?: string; size?: string; bit_rate?: string };
}

export interface MediaInfo {
  file: string;
  container: string;
  durationSec: number;
  sizeBytes: number;
  video: {
    codec: string;
    width: number;
    height: number;
    /** Dimensiones de visualización (aplicando rotación). */
    displayWidth: number;
    displayHeight: number;
    fps: number;
    rotation: number;
    pixFmt: string;
    hdr: 'none' | 'hlg' | 'pq';
    variableFrameRate: boolean;
    /** Duración de la pista de video (puede diferir de la del contenedor). */
    durationSec: number;
  } | null;
  audio: { codec: string; sampleRate: number; channels: number } | null;
}

export const SUPPORTED_EXTENSIONS = ['.mp4', '.mov', '.m4v'] as const;

export function isSupportedVideo(file: string): boolean {
  const lower = file.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((e) => lower.endsWith(e)) && !file.split('/').pop()!.startsWith('.');
}

function parseRate(r?: string): number {
  if (!r) return 0;
  const [n, d] = r.split('/').map(Number);
  if (!n || !d) return 0;
  return n / d;
}

export async function probeMedia(file: string): Promise<MediaInfo> {
  const data = await ffprobeJson<FfprobeOutput>(file);
  const v = data.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = data.streams.find((s) => s.codec_type === 'audio');
  const duration = Number(data.format.duration ?? v?.duration ?? a?.duration ?? 0);
  let video: MediaInfo['video'] = null;
  if (v && v.width && v.height) {
    const rotTag = Number(v.tags?.rotate ?? 0);
    const rotSide = v.side_data_list?.find((s) => typeof s.rotation === 'number')?.rotation ?? 0;
    const rotation = ((Math.round(rotTag || rotSide) % 360) + 360) % 360;
    const swap = rotation === 90 || rotation === 270;
    const avg = parseRate(v.avg_frame_rate);
    const real = parseRate(v.r_frame_rate);
    const fps = avg || real;
    const transfer = v.color_transfer ?? '';
    video = {
      codec: v.codec_name ?? 'unknown',
      width: v.width,
      height: v.height,
      displayWidth: swap ? v.height : v.width,
      displayHeight: swap ? v.width : v.height,
      fps: Math.round(fps * 1000) / 1000,
      rotation,
      pixFmt: v.pix_fmt ?? '',
      hdr: transfer === 'arib-std-b67' ? 'hlg' : transfer === 'smpte2084' ? 'pq' : 'none',
      variableFrameRate: avg > 0 && real > 0 && Math.abs(avg - real) > 0.5,
      durationSec: Number(v.duration ?? duration) || duration,
    };
  }
  return {
    file,
    container: data.format.format_name ?? '',
    durationSec: duration,
    sizeBytes: Number(data.format.size ?? 0),
    video,
    audio: a
      ? { codec: a.codec_name ?? 'unknown', sampleRate: Number(a.sample_rate ?? 0), channels: a.channels ?? 0 }
      : null,
  };
}

export interface IntegrityResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Comprueba integridad: metadatos legibles, duración válida, y decodificación
 * real del primer y último segundo (detecta archivos truncados o copias incompletas).
 */
export async function checkIntegrity(info: MediaInfo): Promise<IntegrityResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!info.video) errors.push('El archivo no contiene una pista de video.');
  if (!(info.durationSec > 0.5)) errors.push('Duración inválida o demasiado corta.');
  if (!info.audio) warnings.push('El archivo no tiene audio: no habrá transcripción ni subtítulos.');
  if (info.video && info.video.fps > 0 && info.video.fps < 15) warnings.push(`FPS bajo (${info.video.fps}).`);
  if (info.video && Math.min(info.video.displayWidth, info.video.displayHeight) < 720)
    warnings.push('Resolución menor a 720p: la calidad final será limitada.');
  if (errors.length === 0) {
    for (const ss of [0, Math.max(0, info.durationSec - 1.5)]) {
      try {
        const r = await ffmpeg(['-v', 'error', '-ss', ss.toFixed(2), '-i', info.file, '-t', '1', '-c:v', 'rawvideo', '-c:a', 'pcm_s16le', '-f', 'null', '-']);
        if (r.stderr.trim()) warnings.push(`Advertencias de decodificación en ${ss.toFixed(1)}s: ${r.stderr.trim().slice(0, 200)}`);
      } catch (e) {
        errors.push(`No se puede decodificar el archivo cerca de ${ss.toFixed(1)}s (¿archivo incompleto?): ${(e as Error).message.slice(0, 200)}`);
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}
