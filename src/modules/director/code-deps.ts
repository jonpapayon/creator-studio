import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../shared/paths';
import type { CompositionType } from '../../shared/storyboard';

/**
 * Huella de código por componente para el render incremental: cada escena depende solo de los archivos
 * que de verdad usa (su componente y sus importaciones relativas, de forma transitiva) más el marco común
 * (DirectorMain, kit, fondo, subtítulos, estilos, contratos). Cambiar un componente ya no invalida las
 * escenas que no lo usan. Las dependencias se leen de los propios `import`, no de una lista a mano.
 */
const DIR = path.join(ROOT, 'src', 'remotion', 'director');

/** Archivo de cada componente (la prueba unitaria comprueba que no falte ninguno). */
export const COMPONENT_FILES: Record<CompositionType, string> = {
  'kinetic-title': 'components/KineticTitle.tsx',
  counter: 'components/Counter.tsx',
  process: 'components/ProcessDiagram.tsx',
  progress: 'components/ProgressMeter.tsx',
  'photo-focus': 'components/PhotoFocus.tsx',
  checklist: 'components/Checklist.tsx',
  notifications: 'components/Notifications.tsx',
  chat: 'components/Chat.tsx',
  funnel: 'components/Funnel.tsx',
  'bar-chart': 'components/BarChart.tsx',
  timeline: 'components/Timeline.tsx',
  'split-screen': 'components/SplitScreen.tsx',
  calendar: 'components/Calendar.tsx',
  flow: 'components/Flow.tsx',
  collage: 'components/Collage.tsx',
  'end-card': 'components/EndCard.tsx',
  'network-title': 'components/NetworkTitle.tsx',
  'data-scatter': 'components/DataScatter.tsx',
  'data-converge': 'components/DataConverge.tsx',
  query: 'components/Query.tsx',
  'statement-close': 'components/StatementClose.tsx',
  canvas: 'components/Canvas.tsx',
  'line-chart': 'components/LineChart.tsx',
  map: 'components/MapChart.tsx',
};

/** Marco común a todas las escenas. DirectorMain cuenta solo por su propio contenido (importa todos los componentes). */
const FRAME_FILES = ['kit.tsx', 'components/Backdrop.tsx', 'components/Captions.tsx', 'layers/LayerView.tsx', 'layers/MotifOverlay.tsx'];

const IMPORT_RE = /from\s+['"](\.{1,2}\/[^'"]+)['"]/g;

function resolveImport(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}

/** Cierre transitivo de importaciones relativas (dentro de src/). */
export function dependencyClosure(entries: string[]): string[] {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f) || !fs.existsSync(f)) continue;
    seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(IMPORT_RE)) {
      const r = resolveImport(f, m[1]!);
      if (r && r.startsWith(path.join(ROOT, 'src'))) stack.push(r);
    }
  }
  return [...seen].sort();
}

const hashFiles = (files: string[]) => {
  const h = crypto.createHash('sha1');
  for (const f of files) h.update(path.relative(ROOT, f)).update(fs.readFileSync(f));
  return h.digest('hex').slice(0, 16);
};

let remotionVersion: string | null = null;
function engineVersion(): string {
  remotionVersion ??= (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'remotion', 'package.json'), 'utf8')).version as string;
    } catch {
      return 'unknown';
    }
  })();
  return remotionVersion;
}

/** Huella del marco común + de los componentes indicados. */
export function codeVersionFor(compositions: CompositionType[]): string {
  const frame = dependencyClosure(FRAME_FILES.map((f) => path.join(DIR, f)));
  const main = [path.join(DIR, 'DirectorMain.tsx')];
  const comps = dependencyClosure([...new Set(compositions)].map((c) => path.join(DIR, COMPONENT_FILES[c])));
  return `${engineVersion()}-${hashFiles([...new Set([...main, ...frame, ...comps])].sort())}`;
}
