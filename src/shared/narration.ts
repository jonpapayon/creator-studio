/**
 * Natural Voice Engine — inteligencia de narración (módulo puro: lo usan el motor de voz y la interfaz).
 *
 * Antes de sintetizar, el guion se divide en frases y cada una recibe una dirección de interpretación:
 * su papel (gancho, pregunta, frase clave, explicación, cambio de contexto, enumeración, remate),
 * las palabras que merecen énfasis, la pausa que la sigue según su sentido, un ritmo relativo y una
 * instrucción en lenguaje natural para los motores que la entienden.
 *
 * Cada proveedor aplica solo lo que su motor admite de verdad (ver VoiceCapabilities en el motor):
 * las pausas las inserta siempre el motor de narración; el énfasis y la instrucción, solo si el TTS los soporta.
 */

import { applyPronunciations, type Emotion, type Pronunciation, type VoiceDirection } from './voice-direction';

export type SegmentRole = 'hook' | 'question' | 'key' | 'explanation' | 'transition' | 'list' | 'payoff';

export interface VoiceStyle {
  /** 0–1: cuánto se separan ritmo, tono y énfasis de una lectura neutra. */
  expressiveness: number;
  /** 0–1: energía de la interpretación (motores con control de emoción o instrucciones). */
  intensity: number;
  /** Duración de las pausas por sentido. */
  pauses: 'tight' | 'natural' | 'relaxed';
  /** Dirección de voz (ver voice-direction.ts): preset, acento, personalidad, emoción, formalidad y estilo. */
  preset?: VoiceDirection['preset'];
  accent?: VoiceDirection['accent'];
  personality?: VoiceDirection['personality'];
  emotion?: VoiceDirection['emotion'];
  formality?: VoiceDirection['formality'];
  narrationStyle?: VoiceDirection['narrationStyle'];
  /** Tempo local (0,85–1,3) aplicado en postproducción sobre el audio ya generado: no regenera ni cobra frases. */
  tempo?: number;
  /** Modelo del proveedor cuando admite varios (p. ej. ElevenLabs: eleven_v4, eleven_multilingual_v2). */
  model?: string;
}

/**
 * Ajustes de una frase concreta desde el editor de narración (por posición de la frase dentro de la escena).
 * Lo que no se indica sigue la dirección general.
 */
export interface SegmentOverride {
  /** Toma propia de la frase (cambia la variación de la síntesis solo de esta frase). */
  take?: number | null;
  pauseAfterMs?: number | null;
  /** Palabras a destacar (sustituye al énfasis automático). */
  emphasis?: string[] | null;
  emotion?: Emotion | null;
  /** Multiplicador de ritmo propio (0.85–1.15). */
  rate?: number | null;
  /** 0–1: energía propia. */
  energy?: number | null;
}

export const DEFAULT_VOICE_STYLE: VoiceStyle = { expressiveness: 0.6, intensity: 0.5, pauses: 'natural' };

export interface NarrationSegment {
  sceneId: string;
  /** Índice global de la frase en el guion. */
  index: number;
  text: string;
  role: SegmentRole;
  /** Palabras (tal como aparecen en el texto) que se destacan. */
  emphasis: string[];
  /** Pausa tras la frase (ms), ya escalada por el estilo. */
  pauseAfterMs: number;
  /** Pausas internas (ms) tras puntos suspensivos o dos puntos, por posición de carácter en `spoken`. */
  innerPauses: Array<{ at: number; ms: number }>;
  /** Multiplicador de ritmo relativo a la velocidad elegida (≈0.92–1.06). */
  rate: number;
  /** 0–1: energía relativa de la frase. */
  energy: number;
  /** Dirección de interpretación en español (para motores con instrucciones y para la interfaz). */
  instruction: string;
  /** Toma de voz (0 = primera): cambia la variación de la síntesis. */
  take: number;
  /** Posición de la frase dentro de su escena (identifica la frase en el editor). */
  pos: number;
  /** Texto que se sintetiza: el del guion con el diccionario de pronunciación aplicado. */
  spoken: string;
  /** Emoción propia de la frase (editor) o null. */
  emotion: Emotion | null;
  /** El énfasis lo fijó el usuario (los motores pueden marcarlo con más fuerza). */
  userEmphasis: boolean;
}

export const ROLE_LABELS: Record<SegmentRole, string> = {
  hook: 'Gancho',
  question: 'Pregunta',
  key: 'Frase clave',
  explanation: 'Explicación',
  transition: 'Cambio de contexto',
  list: 'Enumeración',
  payoff: 'Remate',
};

/* ------------------------------ segmentación ------------------------------ */

/** Frases de un texto: corta en . ! ? … seguidos de mayúscula (los puntos suspensivos ante minúscula no cortan). */
export function sentencesOf(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?…])\s+(?=[¿¡"“«]?[A-ZÁÉÍÓÚÑ])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ]/g, '');

const STOP = new Set(
  'el la los las un una unos unas de del al a y o u e ni que en con por para sin su sus tu tus mi mis se lo le les es son ser fue era como mas más muy ya no si sí pero porque cuando donde quien qué cual todo toda este esta esto ese esa eso hay han ha he te me nos the and of to in'.split(' ').map(norm),
);

/** Intensificadores y negaciones que en español hablado suelen llevar el acento de la frase. */
const INTENSIFIERS = new Set(['nunca', 'siempre', 'nadie', 'nada', 'todos', 'todas', 'siquiera', 'jamas', 'realmente', 'mejor', 'peor', 'mismo', 'solo', 'ninguno', 'cada', 'imagina']);
const TRANSITION_OPENERS = /^(y el problema|el problema|pero|sin embargo|en cambio|ahora bien|imagina|piensa|la clave|lo importante|aqui esta|y aqui|por eso|asi que|en resumen|al final)\b/i;
const KEY_MARKERS = /\b(\d+([.,]\d+)?\s?%?|nunca|siempre|todos los días|ni siquiera|la clave|lo importante|la oportunidad|el secreto|no siempre)\b/i;

export interface AnalyzeInput {
  scenes: Array<{ id: string; narration: string; onScreenText?: string; emphasis?: string | null; voiceTake?: number; voiceSegments?: Array<SegmentOverride | null> }>;
  style?: VoiceStyle;
  language?: 'es' | 'en';
  pronunciations?: Pronunciation[];
}

/** Analiza el guion completo y devuelve la dirección de cada frase. */
export function analyzeNarration(input: AnalyzeInput): NarrationSegment[] {
  const style = input.style ?? DEFAULT_VOICE_STYLE;
  const ex = clamp01(style.expressiveness);
  const pauseK = style.pauses === 'tight' ? 0.7 : style.pauses === 'relaxed' ? 1.35 : 1;
  const flat: Array<{ sceneId: string; text: string; sceneEnd: boolean; hint: Set<string>; take: number; pos: number; ov: SegmentOverride | null }> = [];
  for (const sc of input.scenes) {
    const hint = new Set([...(sc.emphasis ?? '').split(/\s+/), ...(sc.onScreenText ?? '').split(/\s+/)].map(norm).filter((w) => w.length >= 4 && !STOP.has(w)));
    const ss = sentencesOf(sc.narration);
    ss.forEach((t, k) => flat.push({ sceneId: sc.id, text: t, sceneEnd: k === ss.length - 1, hint, take: sc.voiceTake ?? 0, pos: k, ov: sc.voiceSegments?.[k] ?? null }));
  }
  const n = flat.length;
  return flat.map((f, i): NarrationSegment => {
    const text = f.text;
    const words = text.split(/\s+/);
    const lower = norm(text.slice(0, 40)) ? text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : text;
    // Papel de la frase
    let role: SegmentRole = 'explanation';
    const commas = (text.match(/,/g) ?? []).length;
    if (i === 0) role = 'hook';
    else if (i === n - 1) role = 'payoff';
    else if (/\?\s*$/.test(text) || /^¿/.test(text)) role = 'question';
    else if (TRANSITION_OPENERS.test(lower)) role = 'transition';
    else if (commas >= 2 && words.length >= 12) role = 'list';
    else if (KEY_MARKERS.test(lower) || words.length <= 8) role = 'key';
    const markerWords = new Set((lower.match(KEY_MARKERS)?.[0] ?? '').split(/\s+/).map(norm).filter((w) => !STOP.has(w)));
    // Énfasis: palabras de la idea visual de la escena, intensificadores y cifras (máx. 2 por frase)
    const scored = words
      .map((w, k) => {
        const n0 = norm(w);
        if (!n0 || STOP.has(n0)) return { w, s: -1 };
        let s = 0;
        if (f.hint.has(n0)) s += 3;
        if (INTENSIFIERS.has(n0)) s += 2.5;
        if (/\d/.test(n0)) s += 3;
        if (markerWords.has(n0)) s += 2;
        if (n0.length >= 7) s += 1;
        if (k >= words.length - 3) s += 0.8; // el acento natural del español cae al final de la frase
        return { w, s };
      })
      .sort((a, b) => b.s - a.s)
      .filter((x, k) => x.s >= 2.5 || (k === 0 && x.s >= 1.8));
    const maxEmph = role === 'list' ? 1 : role === 'explanation' ? 1 : 2;
    const emphasis = [...new Set(scored.slice(0, maxEmph).map((x) => x.w.replace(/[^\p{L}\p{N}%]/gu, '')))].filter(Boolean);
    // Pausas por sentido
    const end = text.trim().slice(-1);
    let pause = end === '?' ? 520 : end === '!' ? 440 : end === '…' ? 600 : end === ',' ? 170 : end === ':' ? 380 : 360;
    if (role === 'hook') pause += 160;
    if (role === 'key') pause += 90;
    if (role === 'question') pause += 80;
    if (!f.sceneEnd) pause -= 40; // dentro de una escena se encadena un poco más
    const next = flat[i + 1];
    if (next && TRANSITION_OPENERS.test(next.text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))) pause += 140; // respiración antes de un giro
    if (i === n - 1) pause = 0;
    const innerPauses: NarrationSegment['innerPauses'] = [];
    // Las pausas internas se sitúan sobre el texto hablado (con el diccionario de pronunciación aplicado)
    const spoken = applyPronunciations(text, input.pronunciations);
    for (const m of spoken.matchAll(/(…|\.\.\.|:)\s+(?=\S)/g)) innerPauses.push({ at: (m.index ?? 0) + m[0].length, ms: Math.round((m[1] === ':' ? 260 : 420) * pauseK) });
    // Ritmo y energía relativos (escalados por la expresividad)
    const baseRate: Record<SegmentRole, number> = { hook: 0.99, question: 1, key: 0.95, explanation: 1.04, transition: 0.97, list: 1.05, payoff: 0.94 };
    const baseEnergy: Record<SegmentRole, number> = { hook: 0.8, question: 0.65, key: 0.75, explanation: 0.5, transition: 0.6, list: 0.55, payoff: 0.6 };
    const ov = f.ov;
    const rate = ov?.rate != null ? round3(Math.max(0.85, Math.min(1.15, ov.rate))) : round3(1 + (baseRate[role] - 1) * (0.4 + ex));
    const energy = ov?.energy != null ? round3(clamp01(ov.energy)) : round3(0.35 + (baseEnergy[role] - 0.35) * (0.5 + clamp01(style.intensity)));
    const finalEmphasis = ov?.emphasis ? ov.emphasis.filter((w) => w.trim() && text.includes(w)) : emphasis;
    const pauseAfterMs = ov?.pauseAfterMs != null ? Math.max(0, Math.min(3000, Math.round(ov.pauseAfterMs))) : Math.max(0, Math.round(pause * pauseK));
    return {
      sceneId: f.sceneId,
      index: i,
      text,
      role,
      emphasis: finalEmphasis,
      pauseAfterMs: i === n - 1 && ov?.pauseAfterMs == null ? 0 : pauseAfterMs,
      innerPauses,
      rate,
      energy,
      instruction: instructionFor(role, finalEmphasis, ex, style.intensity) + (ov?.emotion ? ` Emoción de esta frase: ${ov.emotion}.` : ''),
      take: ov?.take != null ? ov.take : f.take,
      pos: f.pos,
      spoken,
      emotion: ov?.emotion ?? null,
      userEmphasis: Boolean(ov?.emphasis?.length),
    };
  });
}

function instructionFor(role: SegmentRole, emphasis: string[], ex: number, intensity: number): string {
  const how: Record<SegmentRole, string> = {
    hook: 'Arranca con seguridad y un punto de intriga, como quien cuenta algo que el otro no sabe.',
    question: 'Pregunta genuina y conversacional; deja la frase abierta al final, sin dramatizar.',
    key: 'Frase importante: más pausado, firme, con convicción tranquila.',
    explanation: 'Explica con naturalidad, fluido y cercano, como en una conversación.',
    transition: 'Cambio de idea: baja un poco el ritmo y marca el giro con la voz.',
    list: 'Enumera con ritmo ágil y ligero, sin cantar la lista.',
    payoff: 'Remate: cierra con calma y seguridad, cayendo suave al final.',
  };
  const emph = emphasis.length ? ` Destaca «${emphasis.join('», «')}» con un acento sutil.` : '';
  const amount = ex < 0.35 ? ' Interpretación sobria.' : ex > 0.75 ? ' Interpretación expresiva, con variación clara de entonación.' : '';
  const energy = intensity > 0.7 ? ' Energía alta.' : intensity < 0.3 ? ' Energía contenida.' : '';
  return `${how[role]}${emph}${amount}${energy}`;
}

/** Instrucción base de personaje para motores con instrucciones (OpenAI). */
export function personaInstruction(language: 'es' | 'en', gender: 'male' | 'female' | null): string {
  if (language === 'en') return 'Natural, confident, conversational adult narrator. Not a commercial announcer. No exaggerated pronunciation.';
  const who = gender === 'female' ? 'Mujer adulta' : 'Hombre adulto';
  return `${who} mexicano. Español de México natural (acento neutro de la Ciudad de México), voz segura, conversacional, inteligente y contemporánea. No es un locutor comercial: nada de entonación de anuncio ni pronunciación exagerada. Varía la entonación entre frases de forma natural.`;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;
