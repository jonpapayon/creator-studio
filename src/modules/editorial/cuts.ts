import type { CutSegment, EditSettings, RemovedRange, Word } from '../../shared/schemas';
import type { Range } from '../analysis/silence';
import { norm, similarity } from './text';

export interface CutPlan {
  segments: CutSegment[];
  removed: RemovedRange[];
  outputDuration: number;
}

const NO_DEDUP = new Set(['no', 'si', 'muy', 'mas', 'nunca', 'ya', 'claro', 'bueno', 'mucho', 'poco', 'jaja', 'ja']);

/** Repeticiones evidentes y reinicios: "el el", "vamos a vamos a ver", "el dinero no tiene, el dinero no tiene valor" → se elimina la primera copia. */
export function findRepetitions(words: Word[]): RemovedRange[] {
  const out: RemovedRange[] = [];
  const n = words.map((w) => norm(w.text));
  let i = 0;
  while (i < words.length) {
    let found = false;
    for (let len = 8; len >= 1; len--) {
      if (i + 2 * len > words.length) continue;
      let same = true;
      for (let k = 0; k < len; k++) if (!n[i + k] || n[i + k] !== n[i + len + k]) same = false;
      if (!same) continue;
      if (len === 1 && NO_DEDUP.has(n[i]!)) continue;
      // La segunda copia debe empezar poco después (reinicio), no una repetición retórica lejana.
      const gap = words[i + len]!.start - words[i + len - 1]!.end;
      if (gap > 1.5) continue;
      out.push({
        srcStart: words[i]!.start,
        srcEnd: words[i + len]!.start,
        reason: 'repetition',
        detail: words.slice(i, i + len).map((w) => w.text).join(' '),
      });
      i += len;
      found = true;
      break;
    }
    if (!found) i++;
  }
  return out;
}

export interface Sentence {
  words: Word[];
  start: number;
  end: number;
  text: string;
}

/** Divide en frases por puntuación final o pausas largas. */
export function splitSentences(words: Word[], pause = 0.75, maxWords = 32): Sentence[] {
  const out: Sentence[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ words: cur, start: cur[0]!.start, end: cur[cur.length - 1]!.end, text: cur.map((w) => w.text).join(' ') });
    cur = [];
  };
  words.forEach((w, i) => {
    const next = words[i + 1];
    cur.push(w);
    if (/[.!?…]["»]?$/.test(w.text) || (next && next.start - w.end >= pause) || cur.length >= maxWords) flush();
  });
  flush();
  return out;
}

/**
 * Tomas repetidas: si una frase es reiniciada (la siguiente comienza igual),
 * se conserva la ÚLTIMA versión, que suele ser la buena.
 */
export function findRetakes(sentences: Sentence[]): RemovedRange[] {
  const out: RemovedRange[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const a = sentences[i]!;
    for (const b of sentences.slice(i + 1, i + 3)) {
      const k = Math.min(a.words.length, b.words.length, 6);
      if (k < 3) continue;
      let sim = 0;
      for (let j = 0; j < k; j++) sim += similarity(a.words[j]!.text, b.words[j]!.text);
      sim /= k;
      // Frase A incompleta o casi idéntica que se vuelve a decir en B
      const lenRatio = a.words.length / b.words.length;
      if (sim >= 0.8 && lenRatio <= 1.25 && b.start - a.end < 6) {
        out.push({ srcStart: a.start, srcEnd: b.start, reason: 'retake', detail: a.text });
        break;
      }
    }
  }
  return out;
}

function mergeRanges(ranges: RemovedRange[]): RemovedRange[] {
  const s = [...ranges].sort((a, b) => a.srcStart - b.srcStart);
  const out: RemovedRange[] = [];
  for (const r of s) {
    const last = out[out.length - 1];
    if (last && r.srcStart <= last.srcEnd + 1e-3) {
      if (r.srcEnd > last.srcEnd) last.srcEnd = r.srcEnd;
      if (r.reason !== last.reason && !(last.detail ?? '').includes(`+${r.reason}`)) last.detail = `${last.detail ?? ''}+${r.reason}${r.detail ? `(${r.detail})` : ''}`;
    } else out.push({ ...r });
  }
  return out;
}

/** Ajusta a la rejilla de frames para que audio y video corten exactamente en el mismo punto. */
const snap = (t: number, fps: number) => Math.round(t * fps) / fps;

/**
 * Planifica los jump cuts.
 * - Recorta pausas largas (medidas por energía) dejando una pausa natural, más larga al final de frase.
 * - Nunca corta dentro de una palabra.
 * - Lo que suena (respiraciones, voz no transcrita) no es silencio y no se recorta.
 */
export function planCuts(params: {
  words: Word[];
  silences: Range[];
  speech: Range[];
  duration: number;
  fps: number;
  settings: EditSettings['cuts'];
}): CutPlan {
  const { words, duration, fps, settings } = params;
  let removed: RemovedRange[] = [];
  if (!settings.enabled || words.length === 0) {
    const end = snap(duration, fps);
    return { segments: [{ id: 'seg-0', srcStart: 0, srcEnd: end, outStart: 0, outEnd: end }], removed: [], outputDuration: end };
  }

  if (settings.removeRepetitions) removed.push(...findRepetitions(words));
  if (settings.removeRetakes) removed.push(...findRetakes(splitSentences(words)));
  const isRemovedWord = (w: Word) => removed.some((r) => w.start >= r.srcStart - 1e-3 && w.end <= r.srcEnd + 0.05);
  const kept = words.filter((w) => !isRemovedWord(w));

  // Inicio y final
  const first = kept[0] ?? words[0]!;
  const last = kept[kept.length - 1] ?? words[words.length - 1]!;
  if (first.start - 0.15 > 0) removed.push({ srcStart: 0, srcEnd: first.start - 0.15, reason: 'leading' });
  if (last.end + 0.45 < duration) removed.push({ srcStart: last.end + 0.45, srcEnd: duration, reason: 'trailing' });

  // Pausas: se miden por ENERGÍA (verdad de terreno), no por huecos entre palabras.
  // Las respiraciones y muletillas suenan por encima del umbral y se conservan (naturalidad).
  for (const sil of params.silences) {
    if (sil.end - sil.start < settings.minSilence) continue;
    if (sil.end <= first.start || sil.start >= last.end) continue; // inicio/final se tratan aparte
    const prev = [...kept].reverse().find((w) => w.end <= sil.start + 0.08);
    const sentenceEnd = prev ? /[.!?…]["»]?$/.test(prev.text) : false;
    const keepAfter = Math.max(settings.paddingAfter, sentenceEnd ? settings.keepPause + 0.12 : settings.keepPause * 0.6);
    let from = sil.start + keepAfter;
    let to = sil.end - settings.paddingBefore;
    // Nunca cortar dentro de una palabra conservada
    for (const w of kept) {
      if (w.end > from && w.start < to) {
        if (w.start - from > to - w.end) to = Math.min(to, w.start - 0.03);
        else from = Math.max(from, w.end + 0.03);
      }
    }
    if (to - from >= 0.12) removed.push({ srcStart: from, srcEnd: to, reason: 'silence', detail: `${(sil.end - sil.start).toFixed(2)}s` });
  }

  removed = mergeRanges(removed).map((r) => ({ ...r, srcStart: snap(r.srcStart, fps), srcEnd: snap(r.srcEnd, fps) }));

  // Segmentos conservados = complemento
  const segments: CutSegment[] = [];
  let cursor = 0;
  let out = 0;
  const pushSeg = (s: number, e: number) => {
    if (e - s < 1 / fps) return;
    segments.push({ id: `seg-${segments.length}`, srcStart: s, srcEnd: e, outStart: snap(out, fps), outEnd: snap(out + (e - s), fps) });
    out = snap(out + (e - s), fps);
  };
  for (const r of removed) {
    if (r.srcStart > cursor) pushSeg(cursor, r.srcStart);
    cursor = Math.max(cursor, r.srcEnd);
  }
  if (cursor < snap(duration, fps)) pushSeg(cursor, snap(duration, fps));

  // Fragmentos demasiado cortos SIN palabras se descartan; con palabras, se conservan siempre.
  const filtered = segments.filter((s) => {
    const hasWords = kept.some((w) => w.start < s.srcEnd && w.end > s.srcStart);
    if (!hasWords && s.srcEnd - s.srcStart < settings.minFragment) {
      removed.push({ srcStart: s.srcStart, srcEnd: s.srcEnd, reason: 'short-fragment' });
      return false;
    }
    return true;
  });
  out = 0;
  const final = filtered.map((s, i) => {
    const len = s.srcEnd - s.srcStart;
    const seg = { id: `seg-${i}`, srcStart: s.srcStart, srcEnd: s.srcEnd, outStart: snap(out, fps), outEnd: snap(out + len, fps) };
    out = seg.outEnd;
    return seg;
  });
  return { segments: final, removed: mergeRanges(removed), outputDuration: out };
}

/** Convierte un tiempo del original a la línea de tiempo editada (null si fue recortado). */
export function srcToOut(t: number, segments: CutSegment[]): number | null {
  for (const s of segments) {
    if (t >= s.srcStart - 1e-6 && t <= s.srcEnd + 1e-6) return s.outStart + (t - s.srcStart);
  }
  return null;
}

/** Reubica palabras en la línea de tiempo de salida, descartando las recortadas. */
export function remapWords(words: Word[], segments: CutSegment[]): Word[] {
  const out: Word[] = [];
  for (const w of words) {
    const mid = (w.start + w.end) / 2;
    const seg = segments.find((s) => mid >= s.srcStart && mid <= s.srcEnd);
    if (!seg) continue;
    const start = seg.outStart + Math.max(0, w.start - seg.srcStart);
    const end = seg.outStart + Math.min(seg.srcEnd, w.end) - seg.srcStart;
    out.push({ ...w, start: Math.round(start * 1000) / 1000, end: Math.round(Math.max(end, start + 0.05) * 1000) / 1000 });
  }
  return out;
}
