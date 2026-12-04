/**
 * Dirección de voz (módulo puro: lo usan el motor de narración, los proveedores y la interfaz).
 *
 * El usuario dirige la locución como lo haría con un locutor: acento, personalidad, emoción, energía,
 * formalidad y estilo de narración (el ritmo es la velocidad de la voz). Cada proveedor traduce esta
 * dirección a lo que su motor admite de verdad:
 *   - ElevenLabs: estabilidad/estilo/velocidad del modelo y, en v3/v4, una etiqueta de interpretación por frase.
 *   - OpenAI: instrucciones de interpretación en lenguaje natural.
 *   - Azure: prosodia SSML. Chatterbox/Piper: expresividad del modelo.
 * Lo que un motor no admite no se simula: la interfaz lo indica.
 */

export type Accent = 'es-MX' | 'es-419' | 'es-ES' | 'en-US' | 'en-GB';
export type Personality = 'warm' | 'expert' | 'charismatic' | 'calm' | 'energetic' | 'storyteller';
export type Emotion = 'neutral' | 'warm' | 'enthusiastic' | 'serious' | 'intrigued' | 'inspiring' | 'empathetic';
export type Formality = 'casual' | 'neutral' | 'formal';
export type NarrationStyle = 'conversational' | 'commercial' | 'documentary' | 'educational' | 'storytelling' | 'cinematic' | 'social' | 'authoritative';

export const ACCENTS: Array<{ id: Accent; label: string; language: 'es' | 'en' }> = [
  { id: 'es-MX', label: 'Español de México (conversacional)', language: 'es' },
  { id: 'es-419', label: 'Español latinoamericano neutro', language: 'es' },
  { id: 'es-ES', label: 'Español de España', language: 'es' },
  { id: 'en-US', label: 'English (US)', language: 'en' },
  { id: 'en-GB', label: 'English (UK)', language: 'en' },
];

export const PERSONALITIES: Record<Personality, string> = {
  warm: 'Cercana',
  expert: 'Experta',
  charismatic: 'Carismática',
  calm: 'Serena',
  energetic: 'Enérgica',
  storyteller: 'Narradora',
};

export const EMOTIONS: Record<Emotion, string> = {
  neutral: 'Neutra',
  warm: 'Cálida',
  enthusiastic: 'Entusiasta',
  serious: 'Seria',
  intrigued: 'Intrigante',
  inspiring: 'Inspiradora',
  empathetic: 'Empática',
};

export const FORMALITIES: Record<Formality, string> = { casual: 'Casual', neutral: 'Neutra', formal: 'Formal' };

export const NARRATION_STYLES: Record<NarrationStyle, string> = {
  conversational: 'Conversacional',
  commercial: 'Comercial',
  documentary: 'Documental',
  educational: 'Educativa',
  storytelling: 'Storytelling',
  cinematic: 'Cinematográfica',
  social: 'Redes sociales',
  authoritative: 'Autoridad tranquila',
};

/** Dirección completa (lo que se guarda en VoiceStyle además de expresividad, intensidad y pausas). */
export interface VoiceDirection {
  preset: string | null;
  accent: Accent;
  personality: Personality;
  emotion: Emotion;
  formality: Formality;
  narrationStyle: NarrationStyle;
  /** 0–1: rango emocional (cuánto varía la entonación). */
  expressiveness: number;
  /** 0–1: energía vocal. */
  intensity: number;
  pauses: 'tight' | 'natural' | 'relaxed';
  /** Velocidad (ritmo) sugerida por el preset. */
  speed: number;
}

export interface VoicePreset extends VoiceDirection {
  preset: string;
  name: string;
  description: string;
}

const P = (p: Omit<VoicePreset, 'accent'> & { accent?: Accent }): VoicePreset => ({ accent: 'es-MX', ...p });

/** Presets de dirección. El primero es el predeterminado para español de México. */
export const VOICE_PRESETS: VoicePreset[] = [
  P({ preset: 'mx-conversational', name: 'Mexicano conversacional', description: 'Como un amigo que sabe del tema: natural, cercano, sin tono de anuncio.', personality: 'warm', emotion: 'warm', formality: 'casual', narrationStyle: 'conversational', expressiveness: 0.6, intensity: 0.5, pauses: 'natural', speed: 1 }),
  P({ preset: 'commercial', name: 'Comercial profesional', description: 'Seguro y pulido, con energía controlada; vende sin gritar.', personality: 'charismatic', emotion: 'enthusiastic', formality: 'neutral', narrationStyle: 'commercial', expressiveness: 0.55, intensity: 0.65, pauses: 'tight', speed: 1.03 }),
  P({ preset: 'documentary', name: 'Narrador documental', description: 'Pausado, grave y con peso; deja respirar las ideas.', personality: 'storyteller', emotion: 'serious', formality: 'formal', narrationStyle: 'documentary', expressiveness: 0.45, intensity: 0.35, pauses: 'relaxed', speed: 0.95 }),
  P({ preset: 'educational', name: 'Explicador educativo', description: 'Claro y paciente; marca los conceptos clave.', personality: 'expert', emotion: 'warm', formality: 'neutral', narrationStyle: 'educational', expressiveness: 0.5, intensity: 0.45, pauses: 'natural', speed: 0.98 }),
  P({ preset: 'storytelling', name: 'Storytelling', description: 'Cuenta una historia: intriga, giros y pausas con intención.', personality: 'storyteller', emotion: 'intrigued', formality: 'casual', narrationStyle: 'storytelling', expressiveness: 0.75, intensity: 0.5, pauses: 'relaxed', speed: 0.97 }),
  P({ preset: 'cinematic', name: 'Cinematográfico', description: 'Tráiler: frases cortas, gravedad y tensión.', personality: 'storyteller', emotion: 'inspiring', formality: 'formal', narrationStyle: 'cinematic', expressiveness: 0.7, intensity: 0.6, pauses: 'relaxed', speed: 0.93 }),
  P({ preset: 'social', name: 'Redes sociales con energía', description: 'Rápido y con chispa para Reels/TikTok, sin sonar a locutor de radio.', personality: 'energetic', emotion: 'enthusiastic', formality: 'casual', narrationStyle: 'social', expressiveness: 0.75, intensity: 0.8, pauses: 'tight', speed: 1.07 }),
  P({ preset: 'calm-authority', name: 'Calma y autoridad', description: 'Voz segura y tranquila de quien domina el tema.', personality: 'calm', emotion: 'serious', formality: 'formal', narrationStyle: 'authoritative', expressiveness: 0.35, intensity: 0.35, pauses: 'natural', speed: 0.96 }),
];

export const DEFAULT_DIRECTION: VoiceDirection = { ...VOICE_PRESETS[0]! };

export function presetById(id: string | null | undefined): VoicePreset | null {
  return VOICE_PRESETS.find((p) => p.preset === id) ?? null;
}

/** Dirección efectiva a partir de un VoiceStyle guardado (los campos ausentes toman el valor del preset o el predeterminado). */
export function directionOf(style: Partial<VoiceDirection> | undefined | null, language: 'es' | 'en' = 'es'): VoiceDirection {
  const base = presetById(style?.preset) ?? DEFAULT_DIRECTION;
  const d: VoiceDirection = { ...base, ...Object.fromEntries(Object.entries(style ?? {}).filter(([, v]) => v !== undefined && v !== null)) } as VoiceDirection;
  if (language === 'en' && d.accent.startsWith('es')) d.accent = 'en-US';
  if (language === 'es' && d.accent.startsWith('en')) d.accent = 'es-MX';
  return d;
}

/* --------------------------- traducción por motor -------------------------- */

const ACCENT_TEXT: Record<Accent, string> = {
  'es-MX':
    'Español de México auténtico, como se habla en la Ciudad de México en una conversación real: entonación mexicana natural, «s» suave, sin acento neutro de doblaje ni de locutor. Usa la cadencia y la musicalidad del habla mexicana cotidiana.',
  'es-419': 'Español latinoamericano neutro y claro.',
  'es-ES': 'Español de España (castellano peninsular), natural.',
  'en-US': 'Natural General American English.',
  'en-GB': 'Natural British English (RP-leaning, contemporary).',
};

const PERSONALITY_TEXT: Record<Personality, string> = {
  warm: 'Cercano y amable, como alguien de confianza.',
  expert: 'Experto que explica con seguridad y sin presumir.',
  charismatic: 'Carismático y seguro, con sonrisa en la voz.',
  calm: 'Sereno, pausado, transmite control.',
  energetic: 'Con energía y chispa, dinámico.',
  storyteller: 'Narrador que atrapa con la historia.',
};

const EMOTION_TEXT: Record<Emotion, string> = {
  neutral: 'Emoción neutra.',
  warm: 'Tono cálido.',
  enthusiastic: 'Entusiasmo genuino, sin exagerar.',
  serious: 'Tono serio y con peso.',
  intrigued: 'Un punto de intriga y curiosidad.',
  inspiring: 'Inspirador, que deja una idea resonando.',
  empathetic: 'Empático, entiende al que escucha.',
};

const STYLE_TEXT: Record<NarrationStyle, string> = {
  conversational: 'Habla como en una conversación, no como si leyera.',
  commercial: 'Locución comercial moderna: clara y persuasiva, nada de anuncio antiguo.',
  documentary: 'Narración documental: pausada, con gravedad y precisión.',
  educational: 'Explicación didáctica: claridad ante todo, marca los conceptos clave.',
  storytelling: 'Cuenta una historia: crea expectativa y marca los giros.',
  cinematic: 'Narración de tráiler: frases con peso y tensión dramática contenida.',
  social: 'Video corto de redes: ritmo ágil, directo a la cámara, con energía.',
  authoritative: 'Autoridad tranquila: firme, sin prisa, sin dramatizar.',
};

const FORMALITY_TEXT: Record<Formality, string> = { casual: 'Registro informal (tutea).', neutral: 'Registro neutro.', formal: 'Registro formal y cuidado.' };

/** Instrucción de personaje completa para motores con instrucciones en lenguaje natural (OpenAI). */
export function directionInstruction(d: VoiceDirection, gender: 'male' | 'female' | null): string {
  const en = d.accent.startsWith('en');
  const who = en ? (gender === 'female' ? 'Adult woman.' : 'Adult man.') : gender === 'female' ? 'Mujer adulta.' : 'Hombre adulto.';
  return [who, ACCENT_TEXT[d.accent], PERSONALITY_TEXT[d.personality], EMOTION_TEXT[d.emotion], STYLE_TEXT[d.narrationStyle], FORMALITY_TEXT[d.formality], 'Nada de pronunciación exagerada. Varía la entonación entre frases de forma natural.'].join(' ');
}

/**
 * Etiqueta de interpretación de ElevenLabs v3/v4 para una frase (en inglés: así las documenta el modelo).
 * Una sola por frase y solo si la expresividad lo pide; la emoción de la frase manda sobre la global.
 */
export function elevenTag(d: VoiceDirection, role: string, emotion?: Emotion | null): string | null {
  if (d.expressiveness < 0.3 && !emotion) return null;
  const e = emotion ?? d.emotion;
  const byEmotion: Record<Emotion, string | null> = { neutral: null, warm: 'warmly', enthusiastic: 'excited', serious: 'serious', intrigued: 'curious', inspiring: 'inspired', empathetic: 'empathetic' };
  if (emotion) return byEmotion[emotion];
  // Por papel de la frase: el gancho y las preguntas con intriga; el remate con calma
  if (role === 'question') return 'curious';
  if (role === 'payoff') return d.narrationStyle === 'social' || d.narrationStyle === 'commercial' ? 'confident' : 'calm';
  if (role === 'hook') return byEmotion[e] ?? 'confident';
  if (role === 'key') return d.intensity > 0.6 ? 'emphatic' : 'confident';
  return d.expressiveness >= 0.6 ? byEmotion[e] : null;
}

/** Ajustes de ElevenLabs a partir de la dirección y la energía de la frase. */
export function elevenSettings(d: VoiceDirection, model: string, segEnergy: number): { stability: number; similarity_boost: number; style?: number; use_speaker_boost: boolean } {
  const v3 = /^eleven_v[34]/.test(model);
  if (v3) {
    // v3/v4: estabilidad en tres modos (creativo 0 · natural 0,5 · robusto 1). Creativo puede alucinar: solo con expresividad muy alta.
    const stability = d.expressiveness >= 0.85 ? 0 : d.expressiveness <= 0.25 ? 1 : 0.5;
    return { stability, similarity_boost: 0.75, use_speaker_boost: true };
  }
  // v2 / flash: estabilidad continua (baja = más variación) y estilo (exagera el estilo del hablante; alto = inestable)
  const stability = round2(Math.max(0.25, Math.min(0.8, 0.78 - 0.45 * d.expressiveness)));
  const style = round2(Math.max(0, Math.min(0.45, 0.05 + 0.3 * d.expressiveness * (0.5 + 0.5 * segEnergy) + 0.1 * d.intensity)));
  return { stability, similarity_boost: 0.8, style, use_speaker_boost: true };
}

/* ---------------------------- pronunciación ---------------------------- */

export interface Pronunciation {
  /** Palabra o expresión tal como está escrita en el guion. */
  from: string;
  /** Cómo debe decirse (grafía fonética, p. ej. «Uéb Uísards»). */
  to: string;
}

/** Aplica el diccionario de pronunciación (palabra completa, sin distinguir mayúsculas). Los subtítulos conservan el texto original. */
export function applyPronunciations(text: string, list: Pronunciation[] | undefined | null): string {
  let out = text;
  for (const p of list ?? []) {
    const from = p.from.trim();
    if (!from || !p.to.trim()) continue;
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])(${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\p{N}])`, 'giu'), (_m, pre: string) => `${pre}${p.to.trim()}`);
  }
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
