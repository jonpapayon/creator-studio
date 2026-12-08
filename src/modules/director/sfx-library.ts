import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PATHS } from '../../shared/paths';
import type { SfxType } from '../../shared/storyboard';
import { readWav, writeWav } from '../audio/wav';
import { ffmpeg, ffprobeJson } from '../../shared/exec';
import { synthSfx } from './sfx';

/**
 * Biblioteca local de efectos (library/sfx, fuera de Git). Pensada para el paquete gratuito Sonniss GDC
 * (libre de regalías, sin atribución obligatoria, pero NO se puede redistribuir tal cual ni usar para entrenar IA),
 * aunque sirve cualquier carpeta de sonidos con licencia adecuada.
 *
 * Importar: se clasifica cada archivo por su nombre y carpeta (convenciones de Sonniss/UCS: WHOOSH_, UI_Click…),
 * se filtra por duración, se recorta el silencio, se acorta con fundido y se iguala la energía (RMS) a la del
 * efecto sintetizado del mismo tipo: el equilibrio con la voz no cambia. Se guardan WAV mono 48 kHz
 * (decodificación a PCM 24 bits: el ffmpeg de Remotion no trae el codificador pcm_f32le).
 * Mezclar: cada aparición elige una muestra con una semilla (escena + posición): variedad entre apariciones,
 * el mismo resultado en cada render.
 */
export type SfxKind = Exclude<SfxType, 'none'>;
export const SFX_KINDS: SfxKind[] = ['whoosh', 'pop', 'tick', 'notify', 'click', 'impact', 'rise', 'error'];
export const SFX_DIR = path.join(path.dirname(PATHS.musicLibrary), 'sfx');
const FS = 48000;

/** Palabras clave por tipo (nombre de archivo y carpetas; vocabulario de UI de Sonniss/UCS). El primer patrón que coincide decide. */
const RULES: Array<{ kind: SfxKind; re: RegExp; min: number; max: number }> = [
  { kind: 'error', re: /\b(error|errors|denied|deny|fail(ed|ure)?|wrong|invalid|negative|corrupted)\b/, min: 0.08, max: 1.0 },
  { kind: 'notify', re: /\b(notif\w*|chime|ding|ting|ping|message|incoming|alert|success|confirm\w*|accept\w*|twinkle|arp|plucks?|kalimba|ringtone|game entry|reward|coins?)\b/, min: 0.12, max: 1.2 },
  { kind: 'rise', re: /\b(riser?s?|rising|uplifter|build ?ups?|swell|sweep ?up|tension rise)\b/, min: 0.8, max: 4 },
  { kind: 'whoosh', re: /\b(whoosh\w*|swoosh\w*|swish\w*|whsh|swipe|woosh\w*|air ?swing|transition sweep)\b/, min: 0.2, max: 1.0 },
  { kind: 'impact', re: /\b(impacts?|hits?|thud|booms?|slam|stomp|braams?|bass drops?|downers?|drop hit|sub ?drop)\b/, min: 0.25, max: 1.6 },
  { kind: 'click', re: /\b(clicks?|button|tap|switch|toggle|keyboard key|mouse click|snap)\b/, min: 0.02, max: 0.5 },
  { kind: 'tick', re: /\b(ticks?|tock|clock|metronome|ticking)\b/, min: 0.02, max: 0.5 },
  { kind: 'pop', re: /\b(pops?|bubble|blip|plop)\b/, min: 0.03, max: 0.6 },
];
/**
 * Lo que nunca es un efecto corto de interfaz/transición para un video explicativo: ambientes, música, voces,
 * vehículos (sus «pass-by» no son barridos), violencia y terror, y archivos con varias tomas («x4», secuencias).
 */
const EXCLUDE = /\b(loops?|ambien\w*|amb|atmos\w*|roomtone|room tone|music|musical|drone|dialog\w*|vo|vocal\w*|voice|speech|crowd|walla|footsteps?|rain|wind|traffic|forest|birds?|explosion|gun\w*|weapon\w*|sword|scream\w*|gore|blood|monster|creature|alien|growl|horror|creepy|scare|zombie|undead|fight\w*|combat|punch\w*|train|subway|vehicle|motorcycle|car|cars|truck|engine|airplane|plane|passby|pass by|imitation|x ?\d|\d ?x|sequence|random)\b/;
const AUDIO_EXT = /\.(wav|flac|mp3|aiff?|ogg)$/i;

export interface SfxEntry {
  kind: SfxKind;
  file: string; // relativo a library/sfx
  source: string; // ruta original (para saber de dónde viene)
  durationSec: number;
}
export interface SfxIndex {
  version: 1;
  createdAt: string;
  license: string;
  items: SfxEntry[];
}

const words = (p: string) =>
  p
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.\d]+/g, ' ');

/** Tipo de efecto según el nombre (archivo + dos carpetas superiores) o null si no es utilizable. */
export function classifySfx(filePath: string): { kind: SfxKind; strong: boolean } | null {
  const name = words(path.basename(filePath));
  const parents = words(path.dirname(filePath).split(path.sep).slice(-2).join(' '));
  if (EXCLUDE.test(name) || EXCLUDE.test(parents)) return null;
  for (const r of RULES) if (r.re.test(name)) return { kind: r.kind, strong: true };
  // Carpetas con el nombre del tipo (biblioteca propia: library-in/whoosh/…) o categorías UCS
  for (const r of RULES) if (r.re.test(parents) || parents.split(' ').includes(r.kind)) return { kind: r.kind, strong: false };
  return null;
}

function rms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / Math.max(1, x.length));
}

/**
 * Recorta silencio (umbral -45 dBFS), limita la duración con fundido de salida, fundido de entrada de 2 ms e
 * iguala el RMS al del efecto sintetizado del mismo tipo (pico máximo -1 dBFS).
 */
export function conformSample(x: Float32Array, kind: SfxKind, maxSec: number, fs = FS): Float32Array {
  const th = 10 ** (-45 / 20);
  let a = 0;
  while (a < x.length && Math.abs(x[a]!) < th) a++;
  let b = x.length - 1;
  while (b > a && Math.abs(x[b]!) < th) b--;
  const n = Math.min(b - a + 1, Math.round(maxSec * fs));
  if (n <= 0) return new Float32Array(0);
  const y = x.slice(a, a + n);
  const fin = Math.min(n, Math.round(0.002 * fs));
  const fout = Math.min(n, Math.round((n === Math.round(maxSec * fs) ? 0.08 : 0.015) * fs));
  for (let i = 0; i < fin; i++) y[i]! *= i / fin;
  for (let i = 0; i < fout; i++) y[n - 1 - i]! *= i / fout;
  const ref = rms(synthSfx(kind, fs));
  const cur = rms(y);
  let g = cur > 0 ? ref / cur : 1;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(y[i]!));
  if (peak * g > 0.89) g = 0.89 / peak;
  for (let i = 0; i < n; i++) y[i]! *= g;
  return y;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (AUDIO_EXT.test(e.name)) out.push(p);
  }
  return out;
}

const slug = (s: string) =>
  words(s)
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 48) || 'sfx';

/** Orden estable pero mezclado (para no tomar siempre los primeros de una misma serie). */
function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Importa una carpeta a library/sfx. `perKind` muestras como máximo por tipo; se reemplaza la biblioteca anterior.
 * Lee primero solo nombres; la duración (ffprobe) solo de los candidatos, para carpetas de decenas de miles de archivos.
 */
export async function importSfxLibrary(params: {
  from: string;
  perKind?: number;
  license?: string;
  dir?: string;
  log?: (m: string) => void;
  dryRun?: boolean;
}): Promise<SfxIndex> {
  const dir = params.dir ?? SFX_DIR;
  const perKind = params.perKind ?? 12;
  const log = params.log ?? (() => {});
  const files = walk(params.from);
  log(`${files.length} archivos de audio en ${params.from}`);
  const byKind = new Map<SfxKind, Array<{ file: string; strong: boolean }>>();
  for (const f of files) {
    const c = classifySfx(path.relative(params.from, f));
    if (!c) continue;
    const list = byKind.get(c.kind) ?? [];
    list.push({ file: f, strong: c.strong });
    byKind.set(c.kind, list);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-sfx-'));
  const items: SfxEntry[] = [];
  const staged = path.join(dir, '.staging');
  if (!params.dryRun) {
    fs.rmSync(staged, { recursive: true, force: true });
    fs.mkdirSync(staged, { recursive: true });
  }
  try {
    for (const kind of SFX_KINDS) {
      const rule = RULES.find((r) => r.kind === kind)!;
      const cands = (byKind.get(kind) ?? []).sort((x, y) => Number(y.strong) - Number(x.strong) || stableHash(x.file) - stableHash(y.file));
      let got = 0;
      let probed = 0;
      const seenSeries = new Set<string>();
      for (const c of cands) {
        if (got >= perKind || probed >= perKind * 6) break;
        // Una muestra por serie («Whoosh_Fast_01/02/03…»): variedad real
        const series = words(path.basename(c.file)).replace(/\s+\w$/, '').trim();
        if (seenSeries.has(series)) continue;
        probed++;
        let dur = 0;
        try {
          const info = await ffprobeJson<{ format?: { duration?: string } }>(c.file);
          dur = Number(info.format?.duration ?? 0);
        } catch {
          continue;
        }
        // Archivos largos suelen ser tomas múltiples o ambientes: solo hasta 2,5× la duración máxima del tipo
        if (!(dur >= rule.min && dur <= rule.max * 2.5)) continue;
        if (params.dryRun) {
          items.push({ kind, file: '', source: c.file, durationSec: dur });
          seenSeries.add(series);
          got++;
          continue;
        }
        const wav = path.join(tmp, `${kind}-${got}.wav`);
        try {
          await ffmpeg(['-loglevel', 'error', '-i', c.file, '-vn', '-ac', '1', '-ar', String(FS), '-c:a', 'pcm_s24le', wav]);
          const y = conformSample(readWav(wav).channels[0]!, kind, rule.max);
          if (y.length < rule.min * FS * 0.5) continue;
          const rel = path.join(kind, `${String(got + 1).padStart(2, '0')}-${slug(path.basename(c.file))}.wav`);
          fs.mkdirSync(path.join(staged, kind), { recursive: true });
          writeWav(path.join(staged, rel), { sampleRate: FS, channels: [y] });
          items.push({ kind, file: rel, source: path.relative(params.from, c.file), durationSec: Math.round((y.length / FS) * 1000) / 1000 });
          seenSeries.add(series);
          got++;
        } catch (e) {
          log(`  omitido ${path.basename(c.file)}: ${(e as Error).message.slice(0, 100)}`);
        }
      }
      log(`${kind}: ${got} de ${cands.length} candidatos`);
    }
    const index: SfxIndex = { version: 1, createdAt: new Date().toISOString(), license: params.license ?? 'Sonniss GDC Game Audio Bundle — libre de regalías, sin atribución; no redistribuir tal cual ni usar para entrenar IA', items };
    if (!params.dryRun) {
      // Sustitución atómica de la biblioteca anterior
      for (const k of SFX_KINDS) fs.rmSync(path.join(dir, k), { recursive: true, force: true });
      for (const k of SFX_KINDS) if (fs.existsSync(path.join(staged, k))) fs.renameSync(path.join(staged, k), path.join(dir, k));
      fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index, null, 2));
      cache = null;
    }
    return index;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(staged, { recursive: true, force: true });
  }
}

let cache: { dir: string; index: SfxIndex | null; samples: Map<string, Float32Array> } | null = null;

export function loadSfxIndex(dir = SFX_DIR): SfxIndex | null {
  if (cache?.dir === dir) return cache.index;
  const f = path.join(dir, 'index.json');
  let index: SfxIndex | null = null;
  try {
    index = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as SfxIndex) : null;
  } catch {
    index = null;
  }
  cache = { dir, index, samples: new Map() };
  return index;
}

/** Tipos con muestras en la biblioteca. */
export function libraryKinds(dir = SFX_DIR): Set<SfxKind> {
  return new Set((loadSfxIndex(dir)?.items ?? []).filter((x) => fs.existsSync(path.join(dir, x.file))).map((x) => x.kind));
}

/** Muestra de la biblioteca para un tipo, elegida por semilla (o null si no hay ninguna de ese tipo). */
export function librarySample(kind: SfxKind, seed: string, dir = SFX_DIR): Float32Array | null {
  const index = loadSfxIndex(dir);
  const list = (index?.items ?? []).filter((x) => x.kind === kind);
  if (!list.length) return null;
  const pick = list[stableHash(seed) % list.length]!;
  const abs = path.join(dir, pick.file);
  const hit = cache!.samples.get(abs);
  if (hit) return hit;
  if (!fs.existsSync(abs)) return null;
  const audio = readWav(abs);
  if (audio.sampleRate !== FS) return null;
  const x = audio.channels[0]!;
  cache!.samples.set(abs, x);
  return x;
}
