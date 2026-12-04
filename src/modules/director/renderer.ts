import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../../shared/env';
import type { StageContext } from '../../shared/events';
import type { Logger } from '../../shared/logger';
import type { Credit } from '../../shared/schemas';
import type { DirectorTimeline, VideoRequest } from '../../shared/storyboard';
import { timelineStyle } from '../../shared/director-styles';
import { chooseTrack, decodeTrack, loadMusicLibrary, trackCredit, type MusicTrack } from '../audio/music';
import { synthMusic } from './music-synth';
import { mixFinal, type MixStats } from '../audio/process';
import { writeWav } from '../audio/wav';
import { muxFinal } from '../export/export';
import { verifyOutput, type VerifyReport } from '../export/verify';
import { resolveSettings } from '../projects/store';
import { startFileServer } from '../rendering/file-server';
import { getBundle, openRenderBrowser, renderVideo } from '../rendering/remotion-render';
import { ffmpeg } from '../../shared/exec';
import { planSegments } from './segments';
import { codeVersionFor } from './code-deps';
import { toSrt, wordsToSrtCues } from '../transcription/srt';


/**
 * Video Renderer — composición DirectorMain (Remotion, sin audio) + mezcla PCM + mux AAC.
 * Reutiliza el render con watchdog/control de memoria y la mezcla con ducking del pipeline principal.
 * Un único render a la vez (la cola/CLI lo garantiza): pensado para Intel con 8 GB.
 */
export async function renderDirectorVideo(params: {
  projectId: string;
  dir: string;
  request: VideoRequest;
  timeline: DirectorTimeline;
  voice: Float32Array;
  sampleRate: number;
  outFile: string;
  ctx: StageContext;
  log: Logger;
}): Promise<{ verify: VerifyReport; mix: MixStats; credits: Credit[]; srt: string; segments: { total: number; rendered: number }; music: MusicInfo }> {
  const { dir, request, timeline, ctx, log } = params;
  const durationSec = timeline.durationInFrames / timeline.fps;
  const credits: Credit[] = [];

  // 1. Audio: voz (+ SFX ya sumados) y música con ducking, normalizado a -14 LUFS
  const settings = resolveSettings({ audio: { music: request.music, musicUnderVoiceDb: request.musicUnderVoiceDb, fadeOut: 1.2 } }).audio;
  const pick = pickMusic({ request, timeline, projectId: params.projectId, tracks: request.music ? loadMusicLibrary().tracks : [] });
  let music: Float32Array[] | null = null;
  if (pick.source === 'library') {
    music = await decodeTrack(pick.track, path.join(dir, 'audio', 'music-48k.wav'));
    credits.push(trackCredit(pick.track));
  } else if (pick.source === 'synth') {
    const fps = timeline.fps;
    music = synthMusic({
      durationSec,
      sampleRate: params.sampleRate,
      sound: timelineStyle(timeline).sound,
      sceneStarts: timeline.scenes.map((ts) => ts.startFrame / fps),
      inverted: timeline.scenes.map((ts) => ts.scene.inverted),
      motifChanges: motifChangeTimes(timeline),
    });
    log.info(`Música: banda sonora sintetizada del estilo ${timelineStyle(timeline).name}`);
  }
  if (pick.warning) ctx.warn(pick.warning);
  const mix = mixFinal(params.voice, params.sampleRate, music, { settings, endFade: 0.6 });
  const finalWav = path.join(dir, 'audio', 'final.wav');
  writeWav(finalWav, { sampleRate: params.sampleRate, channels: mix.channels });
  log.info(`Mezcla: voz ${mix.stats.voiceLufs} LUFS → final ${mix.stats.finalLufs} LUFS, pico ${mix.stats.finalPeakDb} dBFS`);

  // 2. Video mudo, por segmentos con caché (solo se renderiza lo que cambió)
  const silent = path.join(dir, 'render', 'video.mp4');
  const segDir = path.join(dir, 'render', 'segments');
  fs.mkdirSync(segDir, { recursive: true });
  const serveUrl = await getBundle(log);
  // Huella por componente: cambiar un componente solo invalida las escenas que lo usan
  const segments = planSegments(timeline, (comps) => codeVersionFor(comps), ENV.renderProfile);
  const fileOf = (key: string) => path.join(segDir, `${key}.mp4`);
  const missing = segments.filter((sg) => !fs.existsSync(fileOf(sg.key)));
  const reused = segments.length - missing.length;
  if (reused) ctx.info(`Render incremental: ${reused} de ${segments.length} escenas sin cambios se reutilizan`);
  if (missing.length) {
    const totalFrames = missing.reduce((a, sg) => a + sg.to - sg.from + 1, 0);
    let doneFrames = 0;
    const browser = await openRenderBrowser();
    const server = await startFileServer(dir);
    const t0 = Date.now();
    try {
      for (const sg of missing) {
        const frames = sg.to - sg.from + 1;
        const tmp = path.join(segDir, `${sg.key}.part.mp4`);
        const sub: StageContext = {
          ...ctx,
          progress: (f, d) => ctx.progress((doneFrames + f * frames) / totalFrames, `Escena ${sg.index + 1}/${segments.length} · ${d}`),
        };
        await renderVideo({
          compositionId: 'DirectorMain',
          inputProps: { timeline },
          frameRange: [sg.from, sg.to],
          puppeteerInstance: browser,
          fileServerUrl: server.url,
          projectDir: dir,
          outFile: tmp,
          profile: ENV.renderProfile,
          ctx: sub,
          log,
        });
        fs.renameSync(tmp, fileOf(sg.key));
        doneFrames += frames;
      }
    } finally {
      await server.close();
      await browser.close({ silent: true }).catch(() => {});
    }
    log.info(`Render: ${missing.length} segmento(s) en ${Math.round((Date.now() - t0) / 1000)}s; ${reused} reutilizado(s)`);
  }
  ctx.progress(0.995, 'Uniendo escenas');
  const list = path.join(dir, 'render', 'segments.txt');
  fs.writeFileSync(list, segments.map((sg) => `file '${fileOf(sg.key).replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', silent]);
  // Limpieza: segmentos que ya no forman parte del video
  const keep = new Set(segments.map((sg) => `${sg.key}.mp4`));
  for (const f of fs.readdirSync(segDir)) if (!keep.has(f)) fs.rmSync(path.join(segDir, f), { force: true });

  // 3. Mux + verificación
  fs.mkdirSync(path.dirname(params.outFile), { recursive: true });
  await muxFinal(silent, finalWav, params.outFile, durationSec);
  const verify = await verifyOutput(params.outFile, { width: timeline.width, height: timeline.height, fps: timeline.fps, durationSec, requireAudio: true });
  const srt = toSrt(wordsToSrtCues(timeline.words.map((w) => ({ ...w, confidence: 1, suspect: false }))));
  return { verify, mix: mix.stats, credits, srt, segments: { total: segments.length, rendered: missing.length }, music: pick.info };
}

/** Instantes (s) en que el motivo persistente cambia de estado (inicio de esas escenas). */
export function motifChangeTimes(t: DirectorTimeline): number[] {
  if (!t.motif) return [];
  const out: number[] = [];
  let prev: string | null = null;
  for (const ts of t.scenes) {
    const v = t.motif.states[ts.scene.id];
    if (v !== undefined && v !== prev) {
      if (prev !== null) out.push(ts.startFrame / t.fps);
      prev = v;
    }
  }
  return out;
}

export interface MusicInfo {
  source: 'library' | 'synth' | 'none';
  title: string | null;
}

/**
 * Elige la música: con modo auto, una pista de library/music cuyo estado de ánimo encaje con el estilo
 * (o cualquiera si ninguna lo indica) y, si no hay pistas, la banda sonora sintetizada del estilo.
 */
export function pickMusic(o: { request: VideoRequest; timeline: DirectorTimeline; projectId: string; tracks: MusicTrack[] }): { source: 'library'; track: MusicTrack; info: MusicInfo; warning?: string } | { source: 'synth' | 'none'; info: MusicInfo; warning?: string } {
  const style = timelineStyle(o.timeline);
  if (!o.request.music) return { source: 'none', info: { source: 'none', title: null } };
  const synth = { source: 'synth' as const, info: { source: 'synth' as const, title: `Sintetizada · ${style.name} (${style.sound.bpm} BPM)` } };
  if (o.request.musicMode === 'synth') return synth;
  const pool = o.tracks.filter((t) => !t.testOnly);
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const moods = style.sound.moods.map(norm);
  const matching = pool.filter((t) => t.mood && moods.some((m) => norm(t.mood!).includes(m)));
  const track = chooseTrack(matching.length ? matching : pool, o.projectId, null);
  if (track) return { source: 'library', track, info: { source: 'library', title: `${track.title} — ${track.artist}` } };
  if (o.request.musicMode === 'library') return { source: 'none', info: { source: 'none', title: null }, warning: 'No hay pistas con licencia en library/music: el video se genera sin música.' };
  return synth;
}
