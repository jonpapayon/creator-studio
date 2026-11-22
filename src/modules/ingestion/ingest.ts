import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from '../../shared/exec';
import type { StageContext } from '../../shared/events';
import type { ProjectPaths } from '../../shared/paths';
import type { SourceFile } from '../../shared/schemas';
import { writeJson } from '../projects/store';
import { checkIntegrity, isSupportedVideo, probeMedia, type MediaInfo } from './probe';

/** Orden natural por nombre: toma-2 antes que toma-10. */
export function sortTakes(files: string[]): string[] {
  const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
  return [...files].sort((a, b) => collator.compare(path.basename(a), path.basename(b)));
}

/** Encuentra videos compatibles y un guion opcional (.md/.txt) dentro de una carpeta. */
export function discoverInputs(dir: string): { videos: string[]; script: string | null } {
  const entries = fs.readdirSync(dir).filter((f) => !f.startsWith('.'));
  const videos = sortTakes(entries.filter(isSupportedVideo).map((f) => path.join(dir, f)));
  const script = entries.find((f) => /\.(md|txt)$/i.test(f));
  return { videos, script: script ? path.join(dir, script) : null };
}

export interface IngestResult {
  infos: MediaInfo[];
  sources: SourceFile[];
  mezzanine: { width: number; height: number; durationSec: number; hasAudio: boolean };
  warnings: string[];
}

const TONEMAP =
  'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv';

/**
 * Ingesta: valida, une tomas en orden y crea copias de trabajo.
 * Los originales nunca se modifican: solo se leen.
 *  - mezzanine.mov  H.264 CFR 30 fps (GOP corto para búsquedas rápidas) + PCM 48 kHz
 *  - audio-48k.wav  voz mono para el procesado de audio
 *  - audio-16k.wav  voz mono para Whisper
 *  - proxy.mp4      360p 15 fps para análisis visual (rostros)
 */
export async function ingest(
  files: string[],
  p: ProjectPaths,
  ctx: StageContext,
  opts: { fps: number },
): Promise<IngestResult> {
  if (files.length === 0) throw new Error('No hay archivos de video para importar.');
  const ordered = sortTakes(files);
  fs.mkdirSync(p.work, { recursive: true });
  fs.mkdirSync(p.analysis, { recursive: true });

  const warnings: string[] = [];
  const infos: MediaInfo[] = [];
  for (const [i, f] of ordered.entries()) {
    if (!isSupportedVideo(f)) throw new Error(`Formato no soportado: ${path.basename(f)} (usa MP4, MOV o M4V).`);
    ctx.progress(i / ordered.length * 0.05, `Analizando ${path.basename(f)}`);
    const info = await probeMedia(f);
    const integrity = await checkIntegrity(info);
    if (!integrity.ok) throw new Error(`${path.basename(f)}: ${integrity.errors.join(' ')}`);
    for (const w of integrity.warnings) {
      warnings.push(`${path.basename(f)}: ${w}`);
      ctx.warn(`${path.basename(f)}: ${w}`);
    }
    infos.push(info);
  }
  writeJson(p.probe, infos);

  const first = infos[0]!.video!;
  const portrait = first.displayHeight >= first.displayWidth;
  const W = portrait ? 1080 : 1920;
  const H = portrait ? 1920 : 1080;
  const total = infos.reduce((s, i) => s + (i.video?.durationSec ?? i.durationSec), 0);
  const hasAnyAudio = infos.some((i) => i.audio);

  // --- Pasada 1: mezzanine (une tomas, normaliza tamaño/color, CFR) ---
  const args: string[] = [];
  const filters: string[] = [];
  const concatIn: string[] = [];
  infos.forEach((info, i) => {
    args.push('-i', info.file);
    const v = info.video!;
    const tm = v.hdr !== 'none' ? `${TONEMAP},` : '';
    // Audio y video de cada toma se igualan a la duración del video: si no, `concat`
    // acumularía desfases entre tomas.
    const D = v.durationSec.toFixed(3);
    filters.push(
      `[${i}:v]${tm}scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},format=yuv420p,trim=duration=${D}[v${i}]`,
    );
    if (info.audio) {
      filters.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono,apad,atrim=duration=${D},asetpts=PTS-STARTPTS[a${i}]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=mono,atrim=duration=${D}[a${i}]`);
    }
    concatIn.push(`[v${i}][a${i}]`);
  });
  filters.push(`${concatIn.join('')}concat=n=${infos.length}:v=1:a=1[v][a]`);

  ctx.info(`Creando copia de trabajo ${W}x${H} @ ${opts.fps} fps a partir de ${infos.length} toma(s)`);
  await ffmpeg(
    [
      ...args,
      '-filter_complex', filters.join(';'),
      '-map', '[v]', '-map', '[a]',
      '-r', String(opts.fps), '-fps_mode', 'cfr',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '15', '-bf', '0',
      '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-c:a', 'pcm_s24le',
      '-threads', '4',
      p.mezzanine,
    ],
    { onTime: (t) => ctx.progress(0.05 + 0.8 * (t / total), `Copia de trabajo ${t.toFixed(0)}/${total.toFixed(0)} s`) },
  );

  // --- Pasada 2: audio de análisis y proxy (desde el mezzanine) ---
  await ffmpeg(
    [
      '-i', p.mezzanine,
      '-map', '0:a', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s24le', p.sourceWav,
      '-map', '0:a', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', p.analysisWav,
      '-map', '0:v', '-vf', `scale=${portrait ? 360 : 640}:-2`, '-r', '15',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-an', p.proxy,
    ],
    { onTime: (t) => ctx.progress(0.85 + 0.15 * (t / total), `Proxy y audio de análisis ${t.toFixed(0)}/${total.toFixed(0)} s`) },
  );

  const mezz = await probeMedia(p.mezzanine);
  const sources: SourceFile[] = infos.map((i) => ({
    originalPath: i.file,
    fileName: path.basename(i.file),
    sizeBytes: i.sizeBytes || fs.statSync(i.file).size,
    durationSec: i.durationSec,
    width: i.video?.displayWidth,
    height: i.video?.displayHeight,
    fps: i.video?.fps,
    videoCodec: i.video?.codec,
    hasAudio: Boolean(i.audio),
    rotation: i.video?.rotation,
  }));
  ctx.progress(1, 'Importación completa');
  return {
    infos,
    sources,
    mezzanine: { width: W, height: H, durationSec: mezz.durationSec, hasAudio: hasAnyAudio },
    warnings,
  };
}
