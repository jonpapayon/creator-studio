import type { Word } from '../../shared/schemas';
import { splitSentences, type Sentence } from './cuts';
import { IDIOMS, lookupConcept, type Concept } from './lexicon';
import { findNumbers, isStopword, norm, stripAccents, type ParsedNumber } from './text';

export type MomentTag =
  | 'hook'
  | 'question'
  | 'impact'
  | 'number'
  | 'comparison'
  | 'concept'
  | 'entity'
  | 'example'
  | 'explanation'
  | 'topic-change'
  | 'enumeration'
  | 'conclusion';

export interface ConceptHit {
  concept: Concept;
  word: Word;
  wordIndex: number;
  /** Puntuación de pertinencia (visualidad + recurrencia en el video + posición). */
  score: number;
}

export interface Moment {
  index: number;
  sentence: Sentence;
  tags: MomentTag[];
  score: number;
  numbers: Array<ParsedNumber & { startTime: number; endTime: number; context: string }>;
  concepts: ConceptHit[];
  entities: string[];
  keywords: Word[];
  enumeration: number | null;
  /** Palabra de impacto (para zoom fuerte / palabra destacada). */
  impactWord: Word | null;
  reasons: string[];
}

export interface EditorialAnalysis {
  moments: Moment[];
  topics: Array<{ concept: string; count: number }>;
  summary: { questions: number; numbers: number; concepts: number; topicChanges: number };
}

const INTERROGATIVES = ['qué', 'cómo', 'cuánto', 'cuánta', 'cuántos', 'cuántas', 'cuál', 'cuáles', 'dónde', 'cuándo', 'quién', 'quiénes', 'por qué', 'para qué'];

const MARKERS: Record<'example' | 'explanation' | 'topic' | 'conclusion' | 'impact' | 'comparison', string[]> = {
  example: ['por ejemplo', 'imagina', 'imaginate', 'supongamos', 'pongamos que', 'digamos que', 'como cuando', 'es como si', 'piensa en'],
  explanation: ['es decir', 'o sea', 'esto significa', 'significa que', 'lo que pasa es', 'la razon', 'esto quiere decir', 'porque', 'por lo tanto', 'esto explica'],
  topic: ['ahora', 'pero', 'sin embargo', 'por otro lado', 'ademas', 'despues', 'luego', 'otra cosa', 'vamos con', 'ahora bien', 'en cambio', 'mientras tanto'],
  conclusion: ['en resumen', 'en conclusion', 'por eso', 'asi que', 'al final', 'en pocas palabras', 'la proxima vez', 'resumiendo', 'en definitiva', 'la leccion', 'moraleja'],
  impact: ['nunca', 'siempre', 'jamas', 'increible', 'la clave', 'lo mas importante', 'el secreto', 'nadie', 'la verdad', 'el error', 'el problema', 'cuidado', 'ojo', 'impresionante', 'brutal', 'realmente', 'todo cambia', 'cambio todo', 'peor', 'mejor'],
  comparison: ['mas que', 'menos que', 'en lugar de', 'comparado con', 'versus', 'mientras que', 'a diferencia de', 'el doble', 'la mitad', 'el triple', 'frente a'],
};
const ENUM: Record<string, number> = { primero: 1, primera: 1, segundo: 2, segunda: 2, tercero: 3, tercera: 3, cuarto: 4, cuarta: 4, quinto: 5, quinta: 5 };

const hasMarker = (normText: string, list: string[]) => list.some((m) => new RegExp(`(^|\\s)${m}(\\s|$)`).test(normText));
const startsWithMarker = (normText: string, list: string[]) => list.some((m) => normText.startsWith(m + ' ') || normText === m);

function isQuestion(s: Sentence): boolean {
  const t = s.text.toLowerCase();
  if (/[?¿]/.test(t)) return true;
  const firstWords = s.words.slice(0, 3).map((w) => w.text.toLowerCase().replace(/[^\p{L} ]/gu, ''));
  const head = firstWords.join(' ');
  return INTERROGATIVES.some((q) => head.startsWith(q + ' ') || firstWords.slice(1).join(' ').startsWith(q + ' ') || head === q);
}

/** Nombres propios: palabras capitalizadas que no inician frase ni son stopwords. */
function findEntities(s: Sentence): string[] {
  const out: string[] = [];
  s.words.forEach((w, i) => {
    if (i === 0) return;
    const prev = s.words[i - 1]!;
    if (/[.!?]$/.test(prev.text)) return;
    const clean = w.text.replace(/[^\p{L}\p{N}]/gu, '');
    if (clean.length > 1 && /^\p{Lu}/u.test(clean) && !isStopword(clean)) out.push(clean);
  });
  return [...new Set(out)];
}

export function analyzeTranscript(words: Word[]): EditorialAnalysis {
  const sentences = splitSentences(words, 0.6, 26);
  // Recurrencia de conceptos en todo el video: un tema repetido es central.
  const conceptCount = new Map<string, number>();
  for (const w of words) {
    const c = lookupConcept(w.text);
    if (c) conceptCount.set(c.id, (conceptCount.get(c.id) ?? 0) + 1);
  }

  let prevLen = 0;
  const moments: Moment[] = sentences.map((s, index) => {
    const nt = stripAccents(s.text.toLowerCase()).replace(/[^a-z0-9ñ% ]/g, ' ').replace(/\s+/g, ' ').trim();
    const tags: MomentTag[] = [];
    const reasons: string[] = [];
    if (index === 0) {
      tags.push('hook');
      reasons.push('Primera frase: gancho del video');
    }
    if (isQuestion(s)) {
      tags.push('question');
      reasons.push('Pregunta al espectador');
    }
    const ws = s.words.map((w) => w.text);
    const nums = findNumbers(ws)
      .filter((n) => n.unit !== 'year' || hasMarker(nt, ['en', 'desde', 'para']))
      .map((n) => ({
        ...n,
        startTime: s.words[n.from]!.start,
        endTime: s.words[Math.min(n.to, s.words.length) - 1]!.end,
        context: s.words
          .slice(n.to, n.to + 6)
          .map((w) => w.text.replace(/[.,;:!?]+$/, ''))
          .filter((t) => !isStopword(t))
          .slice(0, 3)
          .join(' '),
      }));
    if (nums.length) {
      tags.push('number');
      reasons.push(`Cifra: ${nums.map((n) => n.display).join(', ')}`);
    }
    if (hasMarker(nt, MARKERS.comparison) && (nums.length >= 2 || /\b(doble|mitad|triple)\b/.test(nt))) {
      tags.push('comparison');
      reasons.push('Comparación explícita');
    }
    const idiomHit = IDIOMS.some((id) => nt.includes(stripAccents(id)));
    const concepts: ConceptHit[] = [];
    if (!idiomHit) {
      s.words.forEach((w, wi) => {
        const c = lookupConcept(w.text);
        if (!c) return;
        // Pertinencia: visualidad + recurrencia + no está negado ("no es un banco")
        const negated = wi > 0 && ['no', 'ni', 'sin'].includes(norm(s.words[wi - 1]!.text));
        if (negated) return;
        const rec = Math.min(3, conceptCount.get(c.id) ?? 1);
        const score = c.weight * 1.0 + (rec - 1) * 0.6 + (wi > 0 ? 0.2 : 0);
        if (!concepts.some((h) => h.concept.id === c.id)) concepts.push({ concept: c, word: w, wordIndex: wi, score });
      });
    }
    // Entre conceptos cercanos (≤3 palabras) gana el más concreto: "comprar manzanas" → manzanas.
    for (let ci = concepts.length - 1; ci >= 0; ci--) {
      const c = concepts[ci]!;
      if (concepts.some((o) => o !== c && Math.abs(o.wordIndex - c.wordIndex) <= 3 && o.concept.weight > c.concept.weight)) concepts.splice(ci, 1);
    }
    if (concepts.length) {
      tags.push('concept');
      reasons.push(`Conceptos visuales: ${concepts.map((c) => c.concept.id).join(', ')}`);
    }
    const entities = findEntities(s);
    if (entities.length) tags.push('entity');
    if (hasMarker(nt, MARKERS.example)) {
      tags.push('example');
      reasons.push('Ejemplo ilustrativo');
    }
    if (hasMarker(nt, MARKERS.explanation)) tags.push('explanation');
    if (index > 0 && startsWithMarker(nt, MARKERS.topic)) {
      tags.push('topic-change');
      reasons.push('Cambio de tema / giro narrativo');
    }
    const firstNorm = norm(s.words[0]?.text ?? '');
    let enumeration: number | null = ENUM[firstNorm] ?? null;
    if (enumeration === null && /^en (primer|segundo|tercer) lugar/.test(nt)) enumeration = nt.includes('primer') ? 1 : nt.includes('segundo') ? 2 : 3;
    if (enumeration !== null) {
      tags.push('enumeration');
      reasons.push(`Enumeración (${enumeration})`);
    }
    if (hasMarker(nt, MARKERS.conclusion)) {
      tags.push('conclusion');
      reasons.push('Conclusión');
    }
    let impactWord: Word | null = null;
    const impactMarker = MARKERS.impact.find((m) => hasMarker(nt, [m]));
    if (/!/.test(s.text) || impactMarker || (s.words.length <= 6 && prevLen >= 14)) {
      tags.push('impact');
      reasons.push(impactMarker ? `Frase de impacto ("${impactMarker}")` : 'Frase corta y contundente');
      const mw = impactMarker?.split(' ').pop();
      impactWord =
        (mw && s.words.find((w) => norm(w.text) === mw)) ||
        s.words.find((w) => !isStopword(w.text) && norm(w.text).length > 3) ||
        null;
    }
    prevLen = s.words.length;

    const keywords = s.words.filter((w) => {
      const n = norm(w.text);
      return (
        lookupConcept(w.text) !== null ||
        nums.some((x) => s.words.slice(x.from, x.to).includes(w)) ||
        entities.includes(w.text.replace(/[^\p{L}\p{N}]/gu, '')) ||
        (impactWord === w) ||
        (n.length >= 8 && !isStopword(w.text))
      );
    });

    const W: Record<MomentTag, number> = {
      hook: 3, question: 2.5, impact: 2, number: 2, comparison: 1.5, conclusion: 2, 'topic-change': 1.5,
      example: 1.5, concept: 1, explanation: 1, entity: 0.5, enumeration: 1.5,
    };
    const score = tags.reduce((a, t) => a + W[t], 0) + concepts.reduce((a, c) => a + c.score * 0.3, 0);
    return { index, sentence: s, tags, score: Math.round(score * 100) / 100, numbers: nums, concepts, entities, keywords, enumeration, impactWord, reasons };
  });

  const topics = [...conceptCount.entries()].sort((a, b) => b[1] - a[1]).map(([concept, count]) => ({ concept, count }));
  return {
    moments,
    topics,
    summary: {
      questions: moments.filter((m) => m.tags.includes('question')).length,
      numbers: moments.reduce((a, m) => a + m.numbers.length, 0),
      concepts: moments.reduce((a, m) => a + m.concepts.length, 0),
      topicChanges: moments.filter((m) => m.tags.includes('topic-change')).length,
    },
  };
}

/** Candidatos a B-roll ordenados por pertinencia, con la ventana temporal de uso. */
export interface BRollCandidate {
  momentIndex: number;
  concept: Concept;
  word: Word;
  /** Tiempo disponible desde la palabra hasta el final de la frase (s). */
  available: number;
  score: number;
}

export function brollCandidates(a: EditorialAnalysis): BRollCandidate[] {
  const out: BRollCandidate[] = [];
  for (const m of a.moments) {
    for (const c of m.concepts) {
      out.push({
        momentIndex: m.index,
        concept: c.concept,
        word: c.word,
        available: m.sentence.end - c.word.start,
        score: c.score + (m.tags.includes('example') ? 0.8 : 0) + (m.tags.includes('hook') ? -1 : 0),
      });
    }
  }
  return out;
}
