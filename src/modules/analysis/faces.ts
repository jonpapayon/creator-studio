import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../shared/exec';
import { PATHS } from '../../shared/paths';

export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FaceSample {
  t: number;
  face: FaceBox | null;
}
export interface FaceAnalysis {
  available: boolean;
  /** Fracción de muestras con rostro detectado. */
  coverage: number;
  /** Caja mediana del rostro principal (coordenadas 0-1, origen arriba-izquierda). */
  primary: FaceBox | null;
  /** Centro de encuadre recomendado (0-1). */
  framing: { x: number; y: number };
  samples: FaceSample[];
  note?: string;
}

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

export const FACE_DETECT_BIN = path.join(PATHS.bin, 'face-detect');

/** Agrega las detecciones: rostro principal = el de mayor área en cada muestra. */
export function aggregateFaces(raw: { t: number; faces: Array<FaceBox & { c: number }> }[]): FaceAnalysis {
  const samples: FaceSample[] = raw.map((s) => {
    const best = s.faces
      .filter((f) => f.c >= 0.5 && f.w > 0.04)
      .sort((a, b) => b.w * b.h - a.w * a.h)[0];
    return { t: s.t, face: best ? { x: best.x, y: best.y, w: best.w, h: best.h } : null };
  });
  const found = samples.filter((s) => s.face).map((s) => s.face!);
  const coverage = samples.length ? found.length / samples.length : 0;
  if (found.length === 0) {
    return { available: true, coverage: 0, primary: null, framing: { x: 0.5, y: 0.4 }, samples, note: 'No se detectó rostro; se usa encuadre central.' };
  }
  const primary = {
    x: median(found.map((f) => f.x)),
    y: median(found.map((f) => f.y)),
    w: median(found.map((f) => f.w)),
    h: median(found.map((f) => f.h)),
  };
  return {
    available: true,
    coverage,
    primary,
    framing: { x: primary.x + primary.w / 2, y: primary.y + primary.h / 2 },
    samples,
  };
}

/** Detecta rostros en el proxy con Apple Vision (binario Swift compilado en setup). */
export async function analyzeFaces(proxyFile: string, onProgress?: (f: number) => void): Promise<FaceAnalysis> {
  if (!fs.existsSync(FACE_DETECT_BIN)) {
    return {
      available: false,
      coverage: 0,
      primary: null,
      framing: { x: 0.5, y: 0.4 },
      samples: [],
      note: 'Detector de rostros no compilado (ejecuta npm run setup). Se usa encuadre central.',
    };
  }
  const res = await run(FACE_DETECT_BIN, [proxyFile, '0.5'], {
    onStderrLine: (l) => {
      const m = l.match(/progress (\d+)\/(\d+)/);
      if (m && onProgress) onProgress(Number(m[1]) / Math.max(1, Number(m[2])));
    },
  });
  const data = JSON.parse(res.stdout) as { samples: { t: number; faces: Array<FaceBox & { c: number }> }[] };
  return aggregateFaces(data.samples);
}
