import { resolveTransition } from '../../shared/director-styles';
import { resolveStoryboardStyles } from './style-registry';
import { FORMATS, type DirectorTimeline, type Storyboard, type TimedWord, type VideoRequest } from '../../shared/storyboard';
import { LEAD_IN, SCENE_GAP, TAIL } from './creative/budget';
import type { SceneData, TimedScene } from '../../shared/storyboard';
import { applySceneData } from '../data';

export const FPS = 30;
const MIN_SCENE = 1.8;
/** Respiro entre el inicio visual de la escena y la voz (deja ver la entrada). */
const VOICE_DELAY = 0.12;

export interface SceneAudio {
  sceneId: string;
  samples: Float32Array;
  durationSec: number;
  /** Palabras relativas al inicio del clip. */
  words: TimedWord[];
  /** Pausa por sentido tras la escena (s); si falta, SCENE_GAP. */
  gapAfter?: number;
  /** Tiempo visual extra tras la voz (s) para ajustar la duración sin ralentizar la voz. */
  holdAfter?: number;
}

export interface BuiltTimeline {
  timeline: DirectorTimeline;
  /** Inicio de la voz de cada escena en la línea de tiempo final (s). */
  voiceStarts: number[];
  durationSec: number;
}

/**
 * Coloca las escenas en la rejilla de frames según la duración real de su narración.
 * La duración final es la suma de las voces + pausas; el ajuste a la duración pedida se hace
 * antes, con la velocidad de la voz.
 */
export function buildTimeline(params: {
  request: VideoRequest;
  storyboard: Storyboard;
  audio: SceneAudio[];
  images: Map<string, NonNullable<TimedScene['image']>>;
  /** Datos abiertos por escena (data.json); las escenas sin datos no cambian. */
  data?: Map<string, SceneData>;
}): BuiltTimeline {
  const { request, storyboard, audio } = params;
  const resolved = resolveStoryboardStyles(storyboard);
  const style = resolved.styles[resolved.key]!;
  const { width, height } = FORMATS[request.format];
  // Transiciones normalizadas al estilo (la primera escena siempre entra por corte)
  // Cada escena con su look (estilo secundario de la dirección) resuelve la transición con su propio estilo
  const styleOf = (look: string | null | undefined) => (look && resolved.styles[look]) || style;
  const scenes = storyboard.scenes.map((s, i) => ({ ...s, transition: i === 0 ? ('cut' as const) : resolveTransition(styleOf(s.look), s.transition) }));
  // Ritmo de edición del estilo: tempo de las pausas entre escenas (la voz no se toca)
  const PACE_GAP = { slow: 1.2, measured: 1, brisk: 0.88, rapid: 0.72 } as const;
  const gapK = PACE_GAP[style.rhythm?.pace ?? 'measured'];
  const voiceStarts: number[] = [];
  const words: TimedWord[] = [];
  const bounds: Array<[number, number]> = [];
  let t = 0;
  scenes.forEach((s, i) => {
    const a = audio.find((x) => x.sceneId === s.id);
    if (!a) throw new Error(`Falta la voz de la escena ${s.id}`);
    const start = t;
    const voiceAt = start + (i === 0 ? LEAD_IN : VOICE_DELAY);
    const isLast = i === scenes.length - 1;
    const end = Math.max(start + MIN_SCENE, start + (s.minDurationSec ?? 0), voiceAt + a.durationSec + (isLast ? TAIL : Math.max(0.12, (a.gapAfter ?? SCENE_GAP) * gapK)) + (a.holdAfter ?? 0));
    voiceStarts.push(voiceAt);
    for (const w of a.words) words.push({ text: w.text, start: round3(voiceAt + w.start), end: round3(voiceAt + w.end) });
    bounds.push([start, end]);
    t = end;
  });
  const frame = (sec: number) => Math.round(sec * FPS);
  const timedScenes = scenes.map((s, i) => {
    const startFrame = frame(bounds[i]![0]);
    const endFrame = frame(bounds[i]![1]);
    const next = scenes[i + 1];
    const data = params.data?.get(s.id) ?? null;
    return {
      scene: data ? applySceneData(s, data) : s,
      ...(data ? { data } : {}),
      startFrame,
      durationInFrames: endFrame - startFrame,
      overlapOut: next && next.transition !== 'cut' ? styleOf(next.look).transitionFrames : 0,
      image: params.images.get(s.id) ?? null,
    };
  });
  const durationInFrames = frame(t);
  return {
    timeline: {
      format: request.format,
      width,
      height,
      fps: FPS,
      durationInFrames,
      style: resolved.key,
      styles: resolved.styles,
      intensity: request.intensity,
      language: request.language,
      title: storyboard.title,
      scenes: timedScenes,
      words,
      subtitles: request.subtitles,
      motif: storyboard.motif ?? null,
    },
    voiceStarts,
    durationSec: durationInFrames / FPS,
  };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
