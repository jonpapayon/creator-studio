import type { Word } from '../../shared/schemas';

export interface SrtCue {
  start: number;
  end: number;
  text: string;
}

export function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (v: number, n = 2) => String(v).padStart(n, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

export function toSrt(cues: SrtCue[]): string {
  return (
    cues
      .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text.trim()}\n`)
      .join('\n') + '\n'
  );
}

/** Agrupa palabras en subtítulos SRT legibles (máx. ~42 caracteres por línea, 2 líneas). */
export function wordsToSrtCues(words: Word[], maxChars = 42, maxDuration = 5): SrtCue[] {
  const cues: SrtCue[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const text = cur.map((w) => w.text).join(' ');
    // Partir en dos líneas por el espacio más cercano al centro
    let lines = text;
    if (text.length > maxChars) {
      const mid = text.length / 2;
      let best = -1;
      for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
      if (best > 0) lines = `${text.slice(0, best)}\n${text.slice(best + 1)}`;
    }
    cues.push({ start: cur[0]!.start, end: cur[cur.length - 1]!.end, text: lines });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const len = cur.map((x) => x.text).join(' ').length + w.text.length + 1;
    const gap = prev ? w.start - prev.end : 0;
    if (cur.length && (len > maxChars * 2 || w.end - cur[0]!.start > maxDuration || gap > 0.7)) flush();
    cur.push(w);
    if (/[.!?…]$/.test(w.text)) flush();
  }
  flush();
  return cues;
}
