import type { VideoRequest } from '../../../shared/storyboard';

export const LANGUAGE_NAME = { es: 'Spanish', en: 'English' } as const;

/**
 * Palabras por segundo efectivas a velocidad 1, incluidas las pausas por sentido del Natural Voice Engine.
 * Medido el 30/11/2026: Chatterbox ≈2,1 (139 palabras → 58 s de habla + 7 s de pausas), Piper ≈2,0.
 */
export const WORDS_PER_SEC = { es: 2.1, en: 2.2 } as const;

/** Pausa entre escenas y márgenes inicial/final (s). */
export const SCENE_GAP = 0.3;
export const LEAD_IN = 0.25;
export const TAIL = 0.7;

export function sceneCountFor(durationSec: number): { min: number; max: number } {
  if (durationSec <= 15) return { min: 3, max: 4 };
  if (durationSec <= 30) return { min: 5, max: 7 };
  if (durationSec <= 45) return { min: 7, max: 10 };
  return { min: 9, max: 13 };
}

/** Número de palabras narradas que caben en la duración pedida. */
export function wordBudget(req: Pick<VideoRequest, 'durationSec' | 'language' | 'voiceSpeed'>): number {
  const scenes = sceneCountFor(req.durationSec);
  const avgScenes = (scenes.min + scenes.max) / 2;
  const speech = req.durationSec - LEAD_IN - TAIL - SCENE_GAP * (avgScenes - 1);
  return Math.round(speech * WORDS_PER_SEC[req.language] * req.voiceSpeed);
}

export const countWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
