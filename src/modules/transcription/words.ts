import type { Transcript, TranscriptSegment, Word } from '../../shared/schemas';
import { detectSilences, type EnergyProfile } from '../analysis/silence';
import { alignToSpeech } from './align';
import type { WhisperRaw } from './whisper';

const isSpecial = (t: string) => /^\s*\[_.*_?\]\s*$/.test(t) || /^\s*\[_/.test(t);
const isPunct = (t: string) => /^[\s.,;:!?¿¡…"'»«)(\-–—]+$/.test(t);

/**
 * Reconstruye palabras a partir de tokens BPE de whisper.
 * Un token que empieza con espacio inicia palabra; la puntuación se adjunta a la anterior.
 * Importante: estos tiempos son estimaciones a nivel de token, no una alineación
 * forzada perfecta; por eso se refinan después con `refineWithEnergy`.
 */
export function tokensToWords(raw: WhisperRaw): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  raw.transcription.forEach((seg, si) => {
    const words: Word[] = [];
    let cur: { text: string; start: number; end: number; ps: number[] } | null = null;
    const flush = () => {
      if (cur && cur.text.trim()) {
        const mean = cur.ps.reduce((a, b) => a + b, 0) / cur.ps.length;
        const min = Math.min(...cur.ps);
        words.push({
          text: cur.text.trim(),
          start: cur.start / 1000,
          end: Math.max(cur.end, cur.start + 60) / 1000,
          confidence: Math.round(mean * 1000) / 1000,
          suspect: min < 0.3 || mean < 0.5,
        });
      }
      cur = null;
    };
    for (const tok of seg.tokens) {
      if (isSpecial(tok.text)) continue;
      const startsWord = /^\s/.test(tok.text);
      if (isPunct(tok.text) && cur) {
        cur.text += tok.text.trim();
        continue;
      }
      if (startsWord || !cur) {
        flush();
        cur = { text: tok.text, start: tok.offsets.from, end: tok.offsets.to, ps: [tok.p] };
      } else {
        cur.text += tok.text;
        cur.end = tok.offsets.to;
        cur.ps.push(tok.p);
      }
    }
    flush();
    if (words.length) {
      segments.push({
        id: si,
        start: words[0]!.start,
        end: words[words.length - 1]!.end,
        text: words.map((w) => w.text).join(' '),
        words,
      });
    }
  });
  return segments;
}

/**
 * Etapa adicional de alineación temporal: ajusta los límites de cada palabra a
 * los ataques/caídas reales de energía del audio. Corrige el sesgo típico de
 * whisper de iniciar palabras dentro de silencios previos o extenderlas en pausas.
 */
export function refineWithEnergy(segments: TranscriptSegment[], profile: EnergyProfile): TranscriptSegment[] {
  const { db, hop, thresholdDb } = profile;
  const voiced = (t: number) => {
    const i = Math.floor(t / hop);
    return i >= 0 && i < db.length && db[i]! > thresholdDb;
  };
  const all = segments.flatMap((s) => s.words);
  for (let i = 0; i < all.length; i++) {
    const w = all[i]!;
    // Buscar voz real DENTRO del intervalo estimado por whisper (que suele extenderse sobre silencios)
    let first = -1;
    let last = -1;
    for (let t = w.start; t < w.end; t += hop) {
      if (voiced(t)) {
        if (first < 0) first = t;
        last = t;
      }
    }
    if (first < 0) {
      // Sin voz en todo el intervalo: posible alucinación o palabra muy débil
      w.suspect = true;
      continue;
    }
    // Inicio: si arrancaba en silencio, avanzar al ataque; si arrancaba con voz, retroceder hasta el ataque (máx. 120 ms)
    if (first > w.start + hop / 2) w.start = first;
    else {
      const prevEnd = i > 0 ? all[i - 1]!.end : 0;
      let t = w.start;
      while (t - hop > prevEnd && t - hop > w.start - 0.12 && voiced(t - hop)) t -= hop;
      w.start = t;
    }
    // Final: recortar la cola de silencio (manteniendo 30 ms de caída natural)
    if (last + hop < w.end - hop) w.end = Math.max(w.start + 0.06, last + hop + 0.03);
  }
  // Monotonía y duraciones mínimas
  for (let i = 0; i < all.length; i++) {
    const w = all[i]!;
    const prev = all[i - 1];
    if (prev && w.start < prev.end) w.start = prev.end;
    if (w.end < w.start + 0.06) w.end = w.start + 0.06;
    w.start = Math.round(w.start * 1000) / 1000;
    w.end = Math.round(w.end * 1000) / 1000;
  }
  for (const s of segments) {
    if (s.words.length) {
      s.start = s.words[0]!.start;
      s.end = s.words[s.words.length - 1]!.end;
    }
  }
  return segments;
}

export function buildTranscript(raw: WhisperRaw, model: string, durationSec: number, profile: EnergyProfile | null): Transcript {
  const segments = tokensToWords(raw);
  const alignment = ['whisper-token-offsets'];
  if (profile) {
    // Alineación forzada a las islas de voz medidas por energía
    const all = segments.flatMap((s) => s.words);
    const { speech } = detectSilences(profile, 0.12);
    const { words: aligned, stats } = alignToSpeech(all, speech);
    let k = 0;
    for (const s of segments) {
      s.words = s.words.map(() => aligned[k++]!);
      s.start = s.words[0]!.start;
      s.end = s.words[s.words.length - 1]!.end;
    }
    alignment.push(`speech-island-dp (islas ${stats.islands}, vacías ${stats.emptyIslands}, desplazamiento medio ${stats.meanShift}s)`);
    // Marcar como dudosas las palabras que whisper situaba lejos de cualquier voz
    for (const w of segments.flatMap((s) => s.words)) if (w.end - w.start < 0.04) w.suspect = true;
  }
  const suspectCount = segments.reduce((n, s) => n + s.words.filter((w) => w.suspect).length, 0);
  return {
    language: raw.result.language,
    model,
    durationSec,
    timing: profile ? 'token-aligned' : 'token',
    alignment,
    segments,
    suspectCount,
    scriptCorrections: 0,
  };
}

export function allWords(t: Transcript): Word[] {
  return t.segments.flatMap((s) => s.words);
}
