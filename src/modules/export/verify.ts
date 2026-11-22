import { ffmpeg, ffprobeJson } from '../../shared/exec';

export interface VerifyReport {
  ok: boolean;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  info: { width: number; height: number; fps: number; videoCodec: string; audioCodec: string | null; sampleRate: number | null; durationSec: number; sizeBytes: number; pixFmt: string };
}

interface Probe {
  streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string; sample_rate?: string; pix_fmt?: string; duration?: string }>;
  format: { duration?: string; size?: string };
}

/**
 * Verificación automática del MP4 final: resolución, FPS, códecs, duración,
 * audio y decodificación completa (integridad).
 */
export async function verifyOutput(
  file: string,
  expected: { width: number; height: number; fps: number; durationSec: number; requireAudio: boolean },
  opts: { fullDecode?: boolean } = {},
): Promise<VerifyReport> {
  const p = await ffprobeJson<Probe>(file);
  const v = p.streams.find((s) => s.codec_type === 'video');
  const a = p.streams.find((s) => s.codec_type === 'audio');
  const [n, d] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number);
  const fps = d ? n! / d : 0;
  const info = {
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    fps: Math.round(fps * 100) / 100,
    videoCodec: v?.codec_name ?? 'none',
    audioCodec: a?.codec_name ?? null,
    sampleRate: a?.sample_rate ? Number(a.sample_rate) : null,
    durationSec: Number(p.format.duration ?? 0),
    sizeBytes: Number(p.format.size ?? 0),
    pixFmt: v?.pix_fmt ?? '',
  };
  const checks: VerifyReport['checks'] = [
    { name: 'Resolución', ok: info.width === expected.width && info.height === expected.height, detail: `${info.width}x${info.height}` },
    { name: 'FPS', ok: Math.abs(info.fps - expected.fps) < 0.05, detail: `${info.fps}` },
    { name: 'Códec de video H.264', ok: info.videoCodec === 'h264', detail: info.videoCodec },
    { name: 'Formato de píxel yuv420p', ok: info.pixFmt === 'yuv420p', detail: info.pixFmt },
    { name: 'Duración', ok: Math.abs(info.durationSec - expected.durationSec) < 0.25, detail: `${info.durationSec.toFixed(2)}s (esperado ${expected.durationSec.toFixed(2)}s)` },
  ];
  if (expected.requireAudio) {
    checks.push({ name: 'Audio AAC', ok: info.audioCodec === 'aac', detail: String(info.audioCodec) });
    checks.push({ name: 'Audio 48 kHz', ok: info.sampleRate === 48000, detail: String(info.sampleRate) });
    const va = Number(v?.duration ?? info.durationSec);
    const aa = Number(a?.duration ?? info.durationSec);
    checks.push({ name: 'Sincronía audio/video (duraciones)', ok: Math.abs(va - aa) < 0.1, detail: `video ${va.toFixed(2)}s · audio ${aa.toFixed(2)}s` });
  }
  if (opts.fullDecode !== false) {
    try {
      const r = await ffmpeg(['-v', 'error', '-i', file, '-c:v', 'rawvideo', '-c:a', 'pcm_s16le', '-f', 'null', '-']);
      checks.push({ name: 'Integridad (decodificación completa)', ok: !r.stderr.trim(), detail: r.stderr.trim().slice(0, 200) || 'sin errores' });
    } catch (e) {
      checks.push({ name: 'Integridad (decodificación completa)', ok: false, detail: (e as Error).message.slice(0, 200) });
    }
  }
  return { ok: checks.every((c) => c.ok), checks, info };
}
