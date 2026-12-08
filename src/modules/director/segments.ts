import type { Scene } from '../../shared/storyboard';
import crypto from 'node:crypto';
import type { CompositionType, DirectorTimeline } from '../../shared/storyboard';

/**
 * Render incremental por segmentos.
 *
 * El video se divide en un segmento por escena: [inicio de la escena, inicio de la siguiente).
 * Cada segmento se identifica por un hash de TODO lo que se ve en esos frames:
 *   - la escena (texto, componente, parámetros, imagen, duración, solape de salida),
 *   - la escena anterior si entra con transición (su salida se ve al principio del segmento),
 *   - las palabras de subtítulos que caen en ese tramo (en tiempo relativo),
 *   - formato, estilo, intensidad, perfil de render y versión del código de composición.
 * Los tiempos son relativos al segmento: si una escena anterior cambia de duración, los segmentos
 * siguientes se desplazan pero NO se vuelven a renderizar.
 */
export interface Segment {
  index: number;
  sceneId: string;
  from: number;
  to: number; // inclusivo
  key: string;
}

/** Diseños de fondo distintos que alternan por índice de escena (ver Backdrop.tsx). */
const BACKDROP_VARIANTS = 4;

/**
 * `codeVersion`: cadena fija (pruebas) o función que da la huella del código de las composiciones que
 * aparecen en el segmento (render incremental por componente, ver code-deps.ts).
 */
export function planSegments(t: DirectorTimeline, codeVersion: string | ((compositions: CompositionType[]) => string), profile: string): Segment[] {
  return t.scenes.map((ts, i) => {
    const from = ts.startFrame;
    const to = (i < t.scenes.length - 1 ? t.scenes[i + 1]!.startFrame : t.durationInFrames) - 1;
    const startSec = from / t.fps;
    const endSec = (to + 1) / t.fps;
    const prev = i > 0 && ts.scene.transition !== 'cut' ? t.scenes[i - 1]! : null;
    const words = t.subtitles
      ? t.words.filter((w) => w.end > startSec - 1.5 && w.start < endSec).map((w) => [w.text, round3(w.start - startSec), round3(w.end - startSec)])
      : [];
    const used = prev ? [ts.scene.composition, prev.scene.composition] : [ts.scene.composition];
    const payload = {
      v: 2,
      codeVersion: typeof codeVersion === 'function' ? codeVersion(used) : codeVersion,
      profile,
      frame: [t.format, t.width, t.height, t.fps, t.style, t.intensity, t.language, t.subtitles],
      length: to - from + 1,
      scene: hashScene(ts.scene),
      dur: ts.durationInFrames,
      overlapOut: ts.overlapOut,
      image: ts.image,
      // Solo si hay datos: así no cambia el hash (ni se re-renderiza) ningún segmento existente
      ...(ts.data ? { data: ts.data } : {}),
      variant: i % BACKDROP_VARIANTS,
      prev: prev ? { scene: hashScene(prev.scene), dur: prev.durationInFrames, overlapOut: prev.overlapOut, image: prev.image, variant: (i - 1) % BACKDROP_VARIANTS } : null,
      words,
      // El motivo persistente se ve en todos los fotogramas
      motif: t.motif ?? null,
    };
    const key = crypto.createHash('sha1').update(JSON.stringify(payload)).digest('hex').slice(0, 24);
    return { index: i, sceneId: ts.scene.id, from, to, key };
  });
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Escena tal como entra en el hash del segmento. `visual.data` y `visual.media` nulos (campos nuevos) se omiten: la caché existente sigue valiendo. */
function hashScene(s: Scene) {
  return { ...s, durationSec: undefined, minDurationSec: undefined, visual: { ...s.visual, data: s.visual.data ?? undefined, media: s.visual.media ?? undefined } };
}
