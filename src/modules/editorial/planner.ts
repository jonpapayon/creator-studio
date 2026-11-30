import crypto from 'node:crypto';
import type {
  BRoll,
  CameraMove,
  Credit,
  CutSegment,
  EditSettings,
  Edl,
  Graphic,
  RemovedRange,
  SubtitleCue,
  Transition,
  Word,
} from '../../shared/schemas';
import type { FaceAnalysis } from '../analysis/faces';
import type { StockPlan } from '../stock/engine';
import type { EditorialAnalysis, Moment } from './analyze';
import { isStopword, norm } from './text';

export interface PlannerInput {
  projectId: string;
  settings: EditSettings;
  brand: string;
  mezzanine: { file: string; width: number; height: number; durationSec: number };
  faces: FaceAnalysis;
  cuts: { segments: CutSegment[]; removed: RemovedRange[]; outputDuration: number };
  words: Word[];
  analysis: EditorialAnalysis;
  stock: StockPlan | null;
  /** Mapea ruta local del recurso → ruta relativa dentro del proyecto. */
  stockFiles: Record<string, string>;
  music: { trackId: string; file: string; credit: Credit } | null;
}

interface Interval {
  start: number;
  end: number;
}
const overlaps = (a: Interval, b: Interval, pad = 0) => a.start < b.end + pad && b.start < a.end + pad;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

const LEADING = /^(en resumen|en conclusi[oó]n|en pocas palabras|resumiendo|por eso|as[ií] que|al final|primero|segundo|tercero|cuarto|quinto|en (primer|segundo|tercer) lugar|por ejemplo|pero|y|entonces|ahora)[,:]?\s+/i;

/** Frase natural y breve para tarjetas: sin muletillas iniciales, sin cortar en una palabra vacía. */
export function naturalPhrase(ws: string[], maxWords = 7): string {
  let text = ws.join(' ').replace(/[¿¡"«»]/g, '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i++) text = text.replace(LEADING, '');
  let parts = text.split(' ').map((w) => w.replace(/[.,;:!?…]+$/, ''));
  if (parts.length > maxWords) {
    parts = parts.slice(0, maxWords);
    while (parts.length > 2 && isStopword(parts[parts.length - 1]!)) parts.pop();
  }
  const out = parts.join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function keyPhrase(m: Moment, maxWords = 6): string {
  // Cortar en la primera pausa fuerte (; :) si deja una frase con sentido
  const ws = m.sentence.words.map((w) => w.text);
  const cut = ws.findIndex((w, i) => i >= 3 && /[;:]$/.test(w));
  return naturalPhrase(cut > 0 ? ws.slice(0, cut + 1) : ws, maxWords);
}

export function planEdit(input: PlannerInput): Edl {
  const { settings, analysis, words } = input;
  const fps = settings.output.fps;
  const duration = input.cuts.outputDuration;
  const moments = analysis.moments;

  /* ---------------- Encuadre ---------------- */
  const face = input.faces.primary;
  const portrait = input.mezzanine.height >= input.mezzanine.width;
  const framing = input.faces.framing;
  const anchor = { x: r3(face ? framing.x : 0.5), y: r3(face ? framing.y : 0.4) };

  /* ---------------- Gráficos a pantalla completa (prioridad: contienen información) ---------------- */
  const graphics: Graphic[] = [];
  const fullBlocks: Interval[] = [];
  if (settings.graphics.enabled) {
    for (const m of moments) {
      const nums = m.numbers.filter((n) => n.unit !== 'year');
      let g: Graphic | null = null;
      if (m.tags.includes('comparison') && nums.length >= 2) {
        const [a, b] = nums as [typeof nums[0], typeof nums[0]];
        g = {
          id: '', start: a.startTime, end: a.startTime + 2.8, type: 'comparison', placement: 'full',
          props: { title: keyPhrase(m, 5), left: { value: a.value, display: a.display, label: a.context }, right: { value: b.value, display: b.display, label: b.context } },
          reason: `Comparación de cifras (${a.display} vs ${b.display}): se visualiza para facilitar la comprensión`,
        };
      } else if (nums.length >= 2 && nums[0]!.unit === nums[1]!.unit && /\b(sube|subi[oó]|baja|baj[oó]|pasa|pas[oó]|aumenta|aument[oó]|cae|cay[oó])\b/i.test(m.sentence.text)) {
        const [a, b] = nums as [typeof nums[0], typeof nums[0]];
        g = {
          id: '', start: a.startTime, end: b.endTime + 1.6, type: 'comparison', placement: 'full',
          props: { title: keyPhrase(m, 5), left: { value: a.value, display: a.display, label: 'Antes' }, right: { value: b.value, display: b.display, label: 'Después' } },
          reason: `Cambio de valor (${a.display} → ${b.display}): comparación visual`,
        };
      } else if (nums.length >= 1 && (nums[0]!.unit !== 'plain' || nums[0]!.value >= 1000)) {
        const n = nums[0]!;
        g = {
          id: '', start: n.startTime, end: n.startTime + 2.3, type: 'number', placement: 'full',
          props: { value: n.value, display: n.display, unit: n.unit, label: keyPhrase(m, 6), progress: n.unit === 'percent' && n.value <= 100 ? n.value : null },
          reason: `Cifra relevante (${n.display}): cifra animada para fijar el dato`,
        };
      } else if (m.tags.includes('explanation') && m.tags.includes('concept') === false) {
        const nt = m.sentence.words.map((w) => norm(w.text));
        const k = nt.findIndex((w) => w === 'porque' || w === 'significa');
        if (k > 1 && k < nt.length - 2) {
          const left = m.sentence.words.slice(0, k).map((w) => w.text.replace(/[.,;:!?¿¡]+/g, '')).filter((w) => !isStopword(w)).slice(-3).join(' ');
          const right = m.sentence.words.slice(k + 1).map((w) => w.text.replace(/[.,;:!?¿¡]+/g, '')).filter((w) => !isStopword(w)).slice(0, 3).join(' ');
          if (left && right) {
            const at = m.sentence.words[k]!.start;
            g = {
              id: '', start: at - 0.2, end: Math.min(at + 2.6, m.sentence.end + 0.4), type: 'diagram', placement: 'full',
              props: { from: left, to: right, connector: nt[k] === 'porque' ? 'porque' : 'significa' },
              reason: `Explicación causa→efecto ("${nt[k]}"): diagrama sencillo`,
            };
          }
        }
      }
      if (!g) continue;
      g.start = r3(Math.max(0.3, g.start - 0.1));
      g.end = r3(Math.min(duration - 0.2, g.end));
      if (g.end - g.start < 1.2) continue;
      if (fullBlocks.some((b) => overlaps(b, g!, 1.5))) continue;
      fullBlocks.push({ start: g.start, end: g.end });
      graphics.push(g);
    }
  }

  /* ---------------- B-roll ---------------- */
  const broll: BRoll[] = [];
  if (settings.broll.enabled && input.stock) {
    const maxTotal = settings.broll.maxCoverage * duration;
    let total = 0;
    // Cada recurso puede colocarse en CUALQUIER aparición de su concepto: se prueban en orden de prioridad.
    type Slot = { e: (typeof input.stock.entries)[number]; m: Moment; wordStart: number };
    const slotsFor = (e: (typeof input.stock.entries)[number]): Slot[] =>
      moments
        .flatMap((m) => m.concepts.filter((c) => c.concept.id === e.conceptId).map((c) => ({ e, m, wordStart: c.word.start })))
        .sort((x, y) => Number(y.m.tags.includes('example')) - Number(x.m.tags.includes('example')) || x.wordStart - y.wordStart);
    const entries = input.stock.entries.filter((e) => e.asset);
    const prio = (e: (typeof entries)[number]) => Math.max(0, ...slotsFor(e).map((s) => (s.m.tags.includes('example') ? 2 : 0) + s.m.score * 0.2));
    const accepted: BRoll[] = [];
    for (const e of [...entries].sort((a, b) => prio(b) - prio(a))) {
      for (const { m, wordStart } of slotsFor(e)) {
        if (tryPlace(e, m, wordStart)) break;
      }
    }
    function tryPlace(e: (typeof entries)[number], m: Moment, wordStart: number): boolean {
      const a = e.asset!;
      const start = r3(Math.max(0.8, wordStart - 0.1));
      let end = Math.min(start + settings.broll.maxDuration, m.sentence.end + 0.35, duration - 0.6);
      if (end - start < settings.broll.minDuration) end = Math.min(start + settings.broll.minDuration, duration - 0.6);
      const iv = { start, end: r3(end) };
      if (iv.end - iv.start < settings.broll.minDuration * 0.9) return false;
      if (a.kind === 'video' && a.duration && a.duration < iv.end - iv.start) iv.end = r3(iv.start + a.duration - 0.1);
      if (fullBlocks.some((b) => overlaps(b, iv, 0.4))) return false;
      // Dentro de la misma frase se permite alternar recursos seguidos; entre frases, separación mínima.
      const conflict = accepted.some((b) => {
        const sameMoment = moments.findIndex((mm) => b.start >= mm.sentence.start - 0.2 && b.start <= mm.sentence.end) === m.index;
        return overlaps(b, iv, sameMoment ? 0 : settings.broll.minGap);
      });
      if (conflict) {
        // Encadenar: si se solapa con un B-roll de la misma frase, recortar el anterior
        const prev = accepted.find((b) => overlaps(b, iv) && b.start < iv.start && iv.start - b.start >= settings.broll.minDuration * 0.9);
        const sameMoment = prev && prev.start >= m.sentence.start - 0.2;
        if (!prev || !sameMoment) return false;
        if (accepted.some((b) => b !== prev && overlaps(b, iv))) return false;
        total -= prev.end - prev.start;
        prev.end = iv.start;
        total += prev.end - prev.start;
      }
      if (total + (iv.end - iv.start) > maxTotal) return false;
      const need = iv.end - iv.start;
      const clipOffset = a.kind === 'video' && a.duration ? r3(Math.min(1, Math.max(0, (a.duration - need) * 0.3))) : 0;
      const b: BRoll = {
        id: '', start: iv.start, end: iv.end, kind: a.kind, file: input.stockFiles[a.localPath] ?? a.localPath,
        width: a.width, height: a.height, clipOffset, layout: a.layout,
        concept: e.conceptId, query: e.query,
        reason: `"${m.sentence.words.find((w) => w.start >= wordStart - 0.01)?.text ?? e.conceptId}" → ${a.kind === 'video' ? 'video' : 'imagen'} que muestra ${a.description || e.conceptId} (${a.reason})`,
        credit: { author: a.author, provider: a.provider === 'pexels' ? 'Pexels' : a.provider === 'pixabay' ? 'Pixabay' : a.provider },
      };
      accepted.push(b);
      total += need;
      return true;
    }
    broll.push(...accepted.sort((a, b) => a.start - b.start));
  }
  const coverBlocks: Interval[] = [...fullBlocks, ...broll];

  /* ---------------- Gráficos en zona superior ---------------- */
  if (settings.graphics.enabled) {
    const topGraphics: Graphic[] = [];
    const maxEnum = Math.max(0, ...moments.map((m) => m.enumeration ?? 0));
    // Identidad: firma editorial al inicio
    topGraphics.push({
      id: '', start: 0.2, end: Math.min(2.8, duration), type: 'title', placement: 'top',
      props: { name: input.brand === 'jonatan-constantino' ? 'JONATAN CONSTANTINO' : input.brand, tagline: 'Curiosidad para entender el mundo' },
      reason: 'Identidad de marca al inicio',
    });
    // Sobre una tarjeta marfil, la firma pasa a tinta oscura para seguir siendo legible
    if (broll.some((b) => b.layout === 'card' && b.start < 2.8)) topGraphics[0]!.props.dark = true;
    let lastHighlight = -99;
    for (const m of moments) {
      const s = m.sentence;
      let g: Graphic | null = null;
      if (m.enumeration !== null) {
        g = {
          id: '', start: s.start, end: Math.min(s.end + 0.3, s.start + 3.2), type: maxEnum >= 2 ? 'progress' : 'label', placement: 'top',
          props: { index: m.enumeration, total: Math.max(maxEnum, m.enumeration), text: keyPhrase(m, 5) },
          reason: `Enumeración: punto ${m.enumeration}${maxEnum >= 2 ? ` de ${maxEnum}` : ''}`,
        };
      } else if (m.tags.includes('conclusion') && s.end - s.start > 1.2) {
        g = { id: '', start: s.start, end: Math.min(s.end + 0.3, s.start + 3.6), type: 'card', placement: 'top', props: { kicker: 'En resumen', text: keyPhrase(m, 7) }, reason: 'Conclusión: tarjeta de síntesis' };
      } else if (m.tags.includes('impact') && m.impactWord && m.impactWord.start - lastHighlight > 12 && !m.tags.includes('hook')) {
        const w = m.impactWord;
        g = { id: '', start: w.start - 0.05, end: w.start + 1.6, type: 'highlight', placement: 'top', props: { word: w.text.replace(/[.,;:!?¿¡"]+/g, '') }, reason: `Palabra de impacto: "${w.text}"` };
        lastHighlight = w.start;
      } else if (m.numbers.some((n) => n.unit === 'year')) {
        const n = m.numbers.find((x) => x.unit === 'year')!;
        g = { id: '', start: n.startTime - 0.1, end: n.startTime + 2, type: 'label', placement: 'top', props: { text: n.display }, reason: `Referencia temporal (${n.display})` };
      }
      if (!g) continue;
      g.start = r3(Math.max(0, g.start));
      g.end = r3(Math.min(duration, g.end));
      if (g.end - g.start < 0.8) continue;
      if (fullBlocks.some((b) => overlaps(b, g!))) continue;
      if (g.type === 'highlight' && coverBlocks.some((b) => overlaps(b, g!))) continue;
      if (topGraphics.some((t) => overlaps(t, g!, 1.0))) continue;
      topGraphics.push(g);
    }
    graphics.push(...topGraphics);
  }
  graphics.sort((a, b) => a.start - b.start).forEach((g, i) => (g.id = `gfx-${i}`));
  broll.forEach((b, i) => (b.id = `broll-${i}`));

  /* ---------------- Cámara virtual ---------------- */
  const camera: CameraMove[] = [];
  if (settings.zoom.enabled) {
    const z = settings.zoom;
    const hiddenRatio = (iv: Interval) =>
      coverBlocks.reduce((a, b) => a + Math.max(0, Math.min(iv.end, b.end) - Math.max(iv.start, b.start)), 0) / Math.max(0.01, iv.end - iv.start);
    const tryAdd = (mv: Omit<CameraMove, 'id' | 'anchor'>) => {
      const iv = { start: r3(mv.start), end: r3(Math.min(mv.end, duration)) };
      if (iv.end - iv.start < 1.0) return false;
      if (hiddenRatio(iv) > 0.6) return false;
      const last = camera[camera.length - 1];
      if (last) {
        if (iv.start < last.end + 0.3) return false;
        if (iv.start - last.start < z.minGap) return false;
        // Evitar repetir el mismo nivel de zoom de forma consecutiva y cercana
        if (Math.abs(last.zoom - mv.zoom) < 0.01 && iv.start - last.end < 4) return false;
      }
      camera.push({ ...mv, ...iv, id: '', anchor });
      return true;
    };
    for (const m of moments) {
      const s = m.sentence;
      const len = s.end - s.start;
      if (m.tags.includes('hook')) tryAdd({ start: s.start, end: Math.min(s.end, s.start + 4), zoom: z.emphasis, ease: 0, reason: 'Gancho inicial: encuadre cerrado para captar la atención' });
      else if (m.tags.includes('impact') && m.impactWord) tryAdd({ start: m.impactWord.start, end: Math.max(s.end, m.impactWord.end + 1.0), zoom: z.strong, ease: 0, reason: `Énfasis fuerte en "${m.impactWord.text}"` });
      else if (m.tags.includes('question')) tryAdd({ start: s.start, end: s.end + 0.2, zoom: z.emphasis, ease: 0, reason: 'Pregunta: punch-in hacia el espectador' });
      else if ((m.tags.includes('conclusion') || m.tags.includes('number')) && len > 1.6) tryAdd({ start: s.start, end: s.end, zoom: z.emphasis, ease: Math.min(1.4, len * 0.6), reason: m.tags.includes('conclusion') ? 'Conclusión: acercamiento progresivo' : 'Dato importante: acercamiento progresivo' });
    }
    // Disimular jump cuts: alterna un encuadre ligeramente más cerrado tras cortes sin otro movimiento cercano.
    let lastHide = -99;
    let alt = false;
    input.cuts.segments.forEach((seg, i) => {
      if (i === 0) return;
      const at = seg.outStart;
      const near = camera.some((c) => at > c.start - 0.8 && at < c.end + 0.8);
      if (near || at - lastHide < 4) return;
      alt = !alt;
      if (!alt) return;
      const next = input.cuts.segments[i + 1];
      const end = Math.min(next ? next.outStart : duration, at + 4);
      if (end - at < 1.2) return;
      if (hiddenRatio({ start: at, end }) > 0.6) return;
      if (camera.some((c) => overlaps(c, { start: at, end }, 0.3))) return;
      camera.push({ id: '', start: r3(at), end: r3(end), zoom: 1.06, ease: 0, anchor, reason: 'Cambio de encuadre para disimular el jump cut' });
      lastHide = at;
    });
    camera.sort((a, b) => a.start - b.start).forEach((c, i) => (c.id = `cam-${i}`));
  }

  /* ---------------- Subtítulos ---------------- */
  const emphasisSet = new Set<Word>();
  for (const m of moments) for (const k of m.keywords) emphasisSet.add(k);
  const cues: SubtitleCue[] = [];
  if (settings.subtitles.enabled) {
    const maxChars = settings.subtitles.maxCharsPerLine;
    const maxLines = settings.subtitles.maxLines;
    let cur: Word[] = [];
    const clean = (t: string) => t.replace(/[,;:]+$/, '').replace(/\.{1}$/, '');
    const flush = () => {
      if (!cur.length) return;
      // Repartir en líneas equilibradas
      const texts = cur.map((w) => clean(w.text));
      const totalLen = texts.join(' ').length;
      const lines: Word[][] = [[]];
      let len = 0;
      const target = maxLines > 1 && totalLen > maxChars ? Math.ceil(totalLen / 2) : Infinity;
      cur.forEach((w, i) => {
        const t = texts[i]!;
        if (lines[lines.length - 1]!.length && len + t.length > target && lines.length < maxLines) {
          lines.push([]);
          len = 0;
        }
        lines[lines.length - 1]!.push(w);
        len += t.length + 1;
      });
      cues.push({
        id: `cue-${cues.length}`,
        start: r3(cur[0]!.start),
        end: r3(cur[cur.length - 1]!.end),
        lines: lines.map((l) => l.map((w) => ({ text: clean(w.text), start: r3(w.start), end: r3(w.end), emphasis: emphasisSet.has(w) }))),
      });
      cur = [];
    };
    words.forEach((w, i) => {
      const prev = cur[cur.length - 1];
      const projected = [...cur, w].map((x) => clean(x.text)).join(' ').length;
      if (prev && (projected > maxChars * maxLines || w.start - prev.end > 0.45 || w.end - cur[0]!.start > 3.2)) flush();
      cur.push(w);
      const next = words[i + 1];
      if (/[.!?…]$/.test(w.text) || (/[,;:]$/.test(w.text) && cur.length >= 3) || !next) flush();
    });
    // Mantener cada subtítulo visible hasta el siguiente (máx. 0.4 s extra) para evitar parpadeos
    for (let i = 0; i < cues.length; i++) {
      const next = cues[i + 1];
      const c = cues[i]!;
      c.end = r3(Math.min(next ? next.start : duration, c.end + 0.4));
    }
  }
  let subtitleY = 0.7;
  if (face) {
    const zMax = settings.zoom.strong;
    const bottom = anchor.y + (face.y + face.h - anchor.y) * zMax;
    subtitleY = Math.min(0.74, Math.max(0.64, bottom + 0.13));
  }

  /* ---------------- Transiciones ---------------- */
  const transitions: Transition[] = [];
  for (const b of broll) {
    const m = moments.find((mm) => b.start >= mm.sentence.start - 0.3 && b.start <= mm.sentence.end);
    if (m?.tags.includes('topic-change')) transitions.push({ at: b.start, type: 'fade', duration: 0.2, reason: 'Entrada suave de B-roll en cambio de tema' });
  }
  for (const g of graphics.filter((x) => x.placement === 'full')) transitions.push({ at: g.start, type: 'slide', duration: 0.25, reason: 'Entrada de gráfico explicativo' });
  if (duration > 3) transitions.push({ at: r3(duration - 0.5), type: 'fade', duration: 0.5, reason: 'Cierre del video' });
  transitions.sort((a, b) => a.at - b.at);

  /* ---------------- Créditos ---------------- */
  const credits: Credit[] = [];
  const seen = new Set<string>();
  for (const e of input.stock?.entries ?? []) {
    const a = e.asset;
    if (!a || !broll.some((b) => b.file === (input.stockFiles[a.localPath] ?? a.localPath))) continue;
    const key = `${a.provider}:${a.assetId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    credits.push({ provider: a.provider, assetId: a.assetId, kind: a.kind, author: a.author, authorUrl: a.authorUrl, sourceUrl: a.pageUrl, license: a.license });
  }
  if (input.music) credits.push(input.music.credit);

  const audioMusic = input.music && settings.audio.music
    ? { trackId: input.music.trackId, file: input.music.file, underVoiceDb: settings.audio.musicUnderVoiceDb, gapDb: settings.audio.musicGapDb, fadeIn: settings.audio.fadeIn, fadeOut: settings.audio.fadeOut }
    : null;

  const body = {
    version: 1 as const,
    projectId: input.projectId,
    brand: input.brand,
    output: { width: settings.output.width, height: settings.output.height, fps, durationSec: r3(duration), durationInFrames: Math.max(1, Math.round(duration * fps)) },
    source: {
      file: input.mezzanine.file,
      width: input.mezzanine.width,
      height: input.mezzanine.height,
      durationSec: input.mezzanine.durationSec,
      framing: portrait ? anchor : { x: anchor.x, y: 0.5 },
      faceBox: face ? { x: r3(face.x), y: r3(face.y), w: r3(face.w), h: r3(face.h) } : null,
    },
    video: { segments: input.cuts.segments, removed: input.cuts.removed },
    audio: { voice: 'audio/voice.wav', segments: input.cuts.segments, music: audioMusic, crossfadeMs: 12 },
    camera,
    broll,
    graphics,
    subtitles: { style: settings.subtitles.style, y: r3(subtitleY), cues },
    transitions,
    credits,
  };
  const inputHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { ...body, generatedAt: new Date().toISOString(), inputHash };
}
