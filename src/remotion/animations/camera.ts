import { Easing, interpolate } from 'remotion';
import type { CameraMove } from '../../shared/schemas';

const ease = Easing.bezier(0.33, 0, 0.2, 1);
const RETURN = 0.35;

/**
 * Zoom de la cámara virtual en el instante t (s).
 * - Dentro de un movimiento: interpola desde el nivel previo (ease > 0) o corta (ease = 0).
 * - Tras un movimiento: vuelve a 100% con una interpolación corta y suave.
 */
export function zoomAt(t: number, moves: CameraMove[]): { zoom: number; anchor: { x: number; y: number } } {
  let prevEnd = -Infinity;
  let prevZoom = 1;
  let anchor = { x: 0.5, y: 0.4 };
  for (const m of moves) {
    if (t < m.start) break;
    anchor = m.anchor;
    if (t < m.end) {
      // Nivel de partida: si el movimiento anterior acabó hace poco, se parte de su retorno
      const from = t - prevEnd < RETURN ? prevZoom : 1;
      if (m.ease <= 0) return { zoom: m.zoom, anchor };
      const p = interpolate(t, [m.start, m.start + m.ease], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
      return { zoom: from + (m.zoom - from) * p, anchor };
    }
    prevEnd = m.end;
    prevZoom = m.zoom;
  }
  if (t - prevEnd < RETURN) {
    const p = interpolate(t, [prevEnd, prevEnd + RETURN], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
    return { zoom: prevZoom + (1 - prevZoom) * p, anchor };
  }
  return { zoom: 1, anchor };
}
