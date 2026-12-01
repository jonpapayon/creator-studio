import type { Layer, Scene, SfxType, TimedWord } from './storyboard';

/**
 * Momentos clave de cada componente (frames relativos al inicio de la escena).
 * Módulo puro: lo usan los componentes de Remotion (cuándo aparece cada elemento) y la mezcla de
 * audio (efectos sincronizados con esas apariciones), así imagen y sonido nunca se desfasan.
 */

const STOPWORDS = new Set(['del', 'las', 'los', 'una', 'por', 'con', 'que', 'sin', 'the', 'and', 'for', 'with', 'from', 'tus', 'sus']);

export const normWord = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');

/** Palabras significativas de un elemento (para buscarlas en la narración). */
export function itemKeys(item: string): string[] {
  return item
    .split(/[\s|/]+/)
    .map(normWord)
    .filter((k) => k.length >= 3 && !STOPWORDS.has(k));
}

const stem = (s: string) => s.slice(0, Math.min(s.length, 5));

/** Índice de la palabra de la narración que nombra el elemento (desde `from`), o -1. */
export function findMention(item: string, words: TimedWord[], from = 0): number {
  const keys = itemKeys(item);
  for (let i = from; i < words.length; i++) {
    const w = normWord(words[i]!.text);
    // Coincidencia por raíz (5 letras) y longitud parecida: tolera plurales y conjugaciones
    if (w.length >= 3 && keys.some((k) => stem(k) === stem(w) && Math.abs(k.length - w.length) <= 3)) return i;
  }
  return -1;
}

/**
 * Frame en que la narración menciona cada elemento (primera palabra significativa que coincide),
 * para que los elementos aparezcan cuando la voz los nombra. Sin coincidencia: reparto uniforme.
 */
export function cueFrames(items: string[], words: TimedWord[], fps: number, totalFrames: number, startAt = 8, spanFraction = 0.62): number[] {
  const span = Math.max(1, Math.round(totalFrames * spanFraction) - startAt);
  const even = items.map((_, i) => startAt + Math.round((span * i) / Math.max(1, items.length)));
  let lastIdx = -1;
  const found = items.map((item) => {
    const i = findMention(item, words, lastIdx + 1);
    if (i < 0) return null;
    lastIdx = i;
    return Math.max(0, Math.round(words[i]!.start * fps) - 4);
  });
  return monotonic(found.map((f, i) => f ?? even[i]!), totalFrames);
}

/** Reparto uniforme entre dos fracciones de la escena. */
export function evenFrames(n: number, totalFrames: number, from: number, to: number, minGap = 6): number[] {
  const a = Math.round(totalFrames * from);
  const b = Math.round(totalFrames * to);
  return monotonic(Array.from({ length: n }, (_, i) => a + Math.round(((b - a) * i) / Math.max(1, n - 1 || 1))), totalFrames, minGap);
}

function monotonic(v: number[], totalFrames: number, minGap = 6): number[] {
  const out: number[] = [];
  v.forEach((f, i) => {
    let x = f;
    if (i > 0) x = Math.max(x, out[i - 1]! + minGap);
    out.push(Math.max(0, Math.min(x, totalFrames - 12)));
  });
  return out;
}

export interface CuePlan {
  /** Aparición de cada elemento (alineado con visual.items). */
  frames: number[];
  /** Efecto que acompaña cada aparición. */
  sfx: Exclude<SfxType, 'none'> | null;
  /** Momentos adicionales (p. ej. recordatorio del calendario, abandono del chat). */
  extra: Array<{ key: string; frame: number; sfx: Exclude<SfxType, 'none'> | null }>;
}

/** Frame de entrada de una capa: cuando la voz dice su palabra, en su segundo o, si no, escalonada. */
export function layerEnterFrame(layer: Layer, index: number, words: TimedWord[], fps: number, totalFrames: number): number {
  if (layer.enter.word) {
    const i = findMention(layer.enter.word, words);
    if (i >= 0) return Math.max(0, Math.round(words[i]!.start * fps) - 3);
  }
  if (layer.enter.sec !== null) return Math.min(totalFrames - 6, Math.round(layer.enter.sec * fps));
  return Math.min(totalFrames - 6, 6 + index * 5);
}

/** Plan de apariciones de una escena según su componente, con el ajuste fino de la escena (cueShift). */
export function sceneCues(scene: Scene, words: TimedWord[], fps: number, totalFrames: number): CuePlan {
  const plan = baseCues(scene, words, fps, totalFrames);
  const shift = Math.round((scene.cueShift ?? 0) * fps);
  if (!shift) return plan;
  const clampF = (f: number) => Math.max(0, Math.min(totalFrames - 6, f + shift));
  return { ...plan, frames: plan.frames.map(clampF), extra: plan.extra.map((x) => ({ ...x, frame: clampF(x.frame) })) };
}

function baseCues(scene: Scene, words: TimedWord[], fps: number, totalFrames: number): CuePlan {
  const items = scene.visual.items;
  const n = items.length;
  const second = (k: number) => (k === 1 ? items.map((x) => x.split('|')[1] ?? x) : items.map((x) => x.split('|')[0] ?? x));
  switch (scene.composition) {
    case 'process':
      return { frames: cueFrames(items, words, fps, totalFrames, 10), sfx: 'click', extra: [] };
    case 'checklist':
      return { frames: cueFrames(items, words, fps, totalFrames, 10), sfx: 'tick', extra: [] };
    case 'notifications': {
      // Ráfaga: se acumulan rápido, con ritmo creciente
      const frames: number[] = [];
      let f = 8;
      for (let i = 0; i < n; i++) {
        frames.push(Math.min(f, totalFrames - 12));
        f += Math.max(5, Math.round(fps * (0.5 - i * 0.07)));
      }
      return { frames, sfx: 'notify', extra: [] };
    }
    case 'chat': {
      const frames = evenFrames(n, totalFrames, 0.06, n > 2 ? 0.42 : 0.3, Math.round(fps * 0.55));
      const extra: CuePlan['extra'] = [];
      const last = frames[n - 1] ?? 8;
      if (scene.visual.value !== null) extra.push({ key: 'wait', frame: last + Math.round(fps * 0.5), sfx: 'tick' });
      if (scene.visual.label) extra.push({ key: 'end', frame: Math.max(last + Math.round(fps * 1.6), Math.round(totalFrames * 0.7)), sfx: 'click' });
      return { frames, sfx: 'pop', extra };
    }
    case 'funnel':
      return { frames: cueFrames(items, words, fps, totalFrames, 8, 0.55), sfx: 'click', extra: [{ key: 'leak', frame: Math.round(totalFrames * 0.35), sfx: null }] };
    case 'bar-chart':
      return { frames: items.map((_, i) => 12 + i * 5), sfx: null, extra: [] };
    case 'timeline':
      return { frames: cueFrames(second(1), words, fps, totalFrames, 10), sfx: 'tick', extra: [] };
    case 'split-screen':
      return { frames: cueFrames(second(1), words, fps, totalFrames, 14, 0.6), sfx: 'click', extra: [] };
    case 'calendar': {
      const frames = evenFrames(n, totalFrames, 0.18, 0.55, Math.round(fps * 0.4));
      const extra: CuePlan['extra'] = scene.visual.label ? [{ key: 'reminder', frame: Math.min(totalFrames - 20, (frames[n - 1] ?? 0) + Math.round(fps * 0.9)), sfx: 'notify' }] : [];
      return { frames, sfx: 'pop', extra };
    }
    case 'flow':
      return { frames: cueFrames(items, words, fps, totalFrames, 12, 0.6), sfx: 'click', extra: [{ key: 'hub', frame: 4, sfx: null }] };
    case 'collage':
      return { frames: items.map((_, i) => 14 + i * 7), sfx: null, extra: [] };
    case 'end-card':
      return { frames: items.map(() => Math.round(fps * 1.2)), sfx: null, extra: [] };
    case 'statement-close':
      return { frames: items.map(() => Math.round(fps * 1.4)), sfx: null, extra: [{ key: 'brand', frame: Math.round(fps * 1), sfx: null }] };
    case 'network-title': {
      // Una palabra por golpe, repartidas en la primera mitad de la escena
      const words = scene.onScreenText.split(/\s+/).filter(Boolean);
      const gap = Math.max(5, Math.min(Math.round(fps * 0.42), Math.floor((totalFrames * 0.55) / Math.max(1, words.length))));
      return { frames: words.map((_, i) => 4 + i * gap), sfx: 'tick', extra: [] };
    }
    case 'data-scatter':
      return { frames: cueFrames(items, words, fps, totalFrames, 6, 0.7), sfx: 'pop', extra: [] };
    case 'data-converge': {
      // Caos inicial → viaje al núcleo → conexiones una a una → pulso del sistema
      const move = Math.round(Math.min(totalFrames * 0.15, fps * 0.6));
      const lock = move + Math.round(fps * 0.8);
      const frames = items.map((_, i) => lock + 4 + i * Math.max(3, Math.round(fps * 0.12)));
      return { frames, sfx: 'click', extra: [{ key: 'move', frame: move, sfx: 'rise' }, { key: 'lock', frame: lock, sfx: 'impact' }] };
    }
    case 'query': {
      // Escribe la pregunta, piensa y muestra la respuesta
      const q = items[0] ?? '';
      const typeEnd = 6 + Math.min(Math.round(fps * 0.9), Math.round(q.length * 0.7));
      const answer = typeEnd + Math.round(fps * 0.25);
      const rows = Math.max(1, items.length - 1);
      return { frames: items.map((_, i) => (i === 0 ? 6 : answer + (i - 1) * 4)), sfx: null, extra: [{ key: 'typed', frame: typeEnd, sfx: 'click' }, { key: 'answer', frame: answer, sfx: 'pop' }, { key: 'rows', frame: answer + rows * 4, sfx: null }] };
    }
    default:
      return { frames: [], sfx: null, extra: [] };
  }
}
