import fs from 'node:fs';
import { type NarrationSegment, type VoiceStyle } from '../../../shared/narration';
import { directionOf, elevenSettings, elevenTag } from '../../../shared/voice-direction';
import { cached, hash, type NarrationProvider, type RenderContext, type RenderResult, type VoiceCapabilities, type VoiceEntry } from './providers';

/**
 * ElevenLabs: proveedor premium principal del Natural Voice Engine.
 *
 * - La clave (ELEVENLABS_API_KEY) vive solo en el servidor; la interfaz nunca la ve.
 * - Se sintetiza frase a frase con el texto vecino como contexto (entonación continua entre frases), y cada
 *   frase se guarda en caché por su propio contenido: regenerar una frase no regenera las demás ni vuelve a cobrar.
 * - Sin respaldo silencioso: si la API falla (clave, créditos, voz, límite), el error se muestra tal cual.
 * - El coste real (cabecera `character-cost`) se registra; la estimación previa usa el multiplicador del modelo.
 */
const API = 'https://api.elevenlabs.io';

export const ELEVEN_MODELS: Array<{ id: string; name: string; note: string; creditsPerChar: number; tags: boolean; stitching: boolean; languageCode: boolean }> = [
  { id: 'eleven_v4', name: 'Eleven v4', note: 'La más expresiva y natural; entiende etiquetas de interpretación. Recomendada.', creditsPerChar: 1, tags: true, stitching: true, languageCode: true },
  { id: 'eleven_multilingual_v2', name: 'Multilingual v2', note: 'Muy estable y consistente; menos rango emocional.', creditsPerChar: 1, tags: false, stitching: true, languageCode: false },
  { id: 'eleven_v3', name: 'Eleven v3', note: 'Expresiva con etiquetas; sin encadenado entre frases.', creditsPerChar: 1, tags: true, stitching: false, languageCode: true },
  { id: 'eleven_flash_v2_5', name: 'Flash v2.5', note: '50 % más barata y rápida; menos matices. Para borradores.', creditsPerChar: 0.5, tags: false, stitching: true, languageCode: true },
];

const OUTPUT_FORMATS = new Set(['mp3_44100_128', 'mp3_44100_192', 'pcm_44100', 'pcm_48000', 'pcm_24000']);

export function elevenConfig() {
  const key = process.env.ELEVENLABS_API_KEY?.trim() || null;
  const model = process.env.ELEVENLABS_MODEL?.trim() || 'eleven_v4';
  const fmt = process.env.ELEVENLABS_OUTPUT_FORMAT?.trim() || 'mp3_44100_128';
  return {
    key,
    model,
    outputFormat: OUTPUT_FORMATS.has(fmt) ? fmt : 'mp3_44100_128',
    /** Precio orientativo por 1000 créditos (US$) para mostrar estimaciones; depende de tu plan. */
    usdPer1k: Number(process.env.ELEVENLABS_USD_PER_1K_CREDITS || 0.3),
  };
}

export const modelInfo = (id: string) => ELEVEN_MODELS.find((m) => m.id === id) ?? { id, name: id, note: '', creditsPerChar: 1, tags: /^eleven_v[34]/.test(id), stitching: id !== 'eleven_v3', languageCode: id !== 'eleven_multilingual_v2' };

/** Error de la API con un mensaje claro en español (lo que pasó y qué hacer). */
export class ElevenLabsError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export function explainError(status: number, body: string): ElevenLabsError {
  let code: string | null = null;
  let detail = body.slice(0, 300);
  try {
    const j = JSON.parse(body) as { detail?: { status?: string; code?: string; message?: string } | string };
    if (typeof j.detail === 'string') detail = j.detail;
    else if (j.detail) {
      code = j.detail.status ?? j.detail.code ?? null;
      detail = j.detail.message ?? detail;
    }
  } catch {
    /* cuerpo no JSON */
  }
  const msg = (() => {
    // El código manda sobre el estado HTTP: ElevenLabs responde 401 también a «sin créditos»
    if (code === 'quota_exceeded') return `ElevenLabs: no te quedan créditos suficientes para esta generación. ${detail}`;
    if (code === 'missing_permissions') {
      const perm = /permission (\w+)/.exec(detail)?.[1];
      return `La clave de ElevenLabs no tiene el permiso «${perm ?? '?'}». En elevenlabs.io → Settings → API Keys, edita la clave y activa: Text to Speech, Voices (lectura y escritura para añadir voces de la biblioteca) y User (lectura, para ver tus créditos).`;
    }
    if (code === 'invalid_api_key' || (status === 401 && !code)) return 'ElevenLabs rechazó la clave (401). Revisa ELEVENLABS_API_KEY en .env y reinicia la app.';
    if (code === 'voice_not_found') return 'ElevenLabs: la voz ya no existe en tu cuenta. Elige otra o añádela desde la biblioteca.';
    if (code === 'detected_unusual_activity') return `ElevenLabs bloqueó el uso gratuito por actividad inusual (pasa con VPN o varias cuentas). ${detail}`;
    if (status === 401) return `ElevenLabs denegó la operación (401${code ? `, ${code}` : ''}): ${detail}`;
    if (status === 402 || code === 'payment_required' || code === 'paid_plan_required') {
      if (/library voice/i.test(detail)) return 'ElevenLabs: el plan gratuito no permite usar voces de la biblioteca por la API. Usa una voz predefinida o creada por ti, o pasa a un plan de pago (Starter o superior).';
      if (/format|pcm|192/i.test(detail)) return `ElevenLabs: ese formato de audio exige un plan superior (PCM: Pro; MP3 192k: Creator). Usa ELEVENLABS_OUTPUT_FORMAT=mp3_44100_128. ${detail}`;
      return `ElevenLabs: esta función requiere un plan de pago. ${detail}`;
    }
    if (status === 429) return `ElevenLabs: demasiadas peticiones simultáneas o límite de uso (429). ${detail}`;
    if (status === 422 || status === 400) return `ElevenLabs no aceptó la petición (${status}): ${detail}`;
    return `ElevenLabs: error ${status}. ${detail}`;
  })();
  return new ElevenLabsError(msg, status, code);
}

async function call(path: string, init: RequestInit & { key: string }, attempts = 3): Promise<Response> {
  const { key, ...rest } = init;
  for (let a = 1; ; a++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { ...rest, headers: { 'xi-api-key': key, ...(rest.headers ?? {}) }, signal: AbortSignal.timeout(90_000) });
    } catch (e) {
      if (a >= attempts) throw new ElevenLabsError(`No se pudo conectar con ElevenLabs: ${(e as Error).message}`, 0, 'network');
      await sleep(1500 * a);
      continue;
    }
    // Reintento solo de lo transitorio (límite de concurrencia, errores del servidor): la misma petición, nunca otra voz
    if ((res.status === 429 || res.status >= 500) && a < attempts) {
      const body = await res.text();
      if (res.status === 429 && /quota/.test(body)) throw explainError(res.status, body);
      await sleep(Number(res.headers.get('retry-after') ?? 0) * 1000 || 1500 * a * a);
      continue;
    }
    if (!res.ok) throw explainError(res.status, await res.text());
    return res;
  }
}

async function getJson<T>(path: string): Promise<T> {
  const { key } = elevenConfig();
  if (!key) throw new ElevenLabsError('ElevenLabs no está configurado: añade ELEVENLABS_API_KEY a .env y reinicia la app.', 0, 'not_configured');
  return (await (await call(path, { key, method: 'GET' })).json()) as T;
}

/* ------------------------------ cuenta y voces ------------------------------ */

export interface ElevenSubscription {
  tier: string;
  used: number;
  limit: number;
  remaining: number;
  resetAt: string | null;
  canExtend: boolean;
  status: string;
}

export async function elevenSubscription(): Promise<ElevenSubscription> {
  const s = await getJson<{ tier: string; character_count: number; character_limit: number; next_character_count_reset_unix?: number | null; can_extend_character_limit?: boolean; status: string }>('/v1/user/subscription');
  return {
    tier: s.tier,
    used: s.character_count,
    limit: s.character_limit,
    remaining: Math.max(0, s.character_limit - s.character_count),
    resetAt: s.next_character_count_reset_unix ? new Date(s.next_character_count_reset_unix * 1000).toISOString() : null,
    canExtend: Boolean(s.can_extend_character_limit),
    status: s.status,
  };
}

interface ApiVoice {
  voice_id: string;
  name: string;
  category?: string;
  description?: string | null;
  preview_url?: string | null;
  labels?: Record<string, string>;
  verified_languages?: Array<{ language: string; accent?: string | null; locale?: string | null }>;
}

let voicesCache: { at: number; key: string; voices: ApiVoice[] } | null = null;

export async function elevenVoices(force = false): Promise<ApiVoice[]> {
  const { key } = elevenConfig();
  if (voicesCache && voicesCache.key === key && !force && Date.now() - voicesCache.at < 5 * 60_000) return voicesCache.voices;
  const r = await getJson<{ voices: ApiVoice[] }>('/v2/voices?page_size=100');
  voicesCache = { at: Date.now(), key: key!, voices: r.voices };
  return r.voices;
}

export interface LibraryVoice {
  voiceId: string;
  publicOwnerId: string;
  name: string;
  accent: string | null;
  gender: string | null;
  age: string | null;
  language: string | null;
  useCase: string | null;
  description: string | null;
  previewUrl: string | null;
  freeUsersAllowed: boolean;
  /** Tarifa adicional del autor de la voz (si la hay), en créditos por carácter. */
  rate: number | null;
}

/** Biblioteca pública de voces (filtros por idioma, acento y género). Escucharlas es gratis (muestra alojada en ElevenLabs). */
export async function elevenLibrary(q: { language?: string; accent?: string; gender?: string; search?: string }): Promise<LibraryVoice[]> {
  const params = new URLSearchParams({ page_size: '40' });
  for (const [k, v] of Object.entries(q)) if (v) params.set(k, v);
  const r = await getJson<{ voices: Array<Record<string, unknown>> }>(`/v1/shared-voices?${params}`);
  return r.voices.map((v) => ({
    voiceId: String(v.voice_id),
    publicOwnerId: String(v.public_owner_id),
    name: String(v.name),
    accent: (v.accent as string) ?? null,
    gender: (v.gender as string) ?? null,
    age: (v.age as string) ?? null,
    language: (v.language as string) ?? null,
    useCase: (v.use_case as string) ?? null,
    description: (v.description as string) ?? null,
    previewUrl: (v.preview_url as string) ?? null,
    freeUsersAllowed: v.free_users_allowed !== false,
    rate: typeof v.rate === 'number' ? v.rate : null,
  }));
}

export async function elevenAccents(language = 'es'): Promise<Array<{ accent: string; name: string }>> {
  const r = await getJson<Array<{ accent: string; name: string }> | { accents: Array<{ accent: string; name: string }> }>(`/v1/voices/accents?language=${encodeURIComponent(language)}`);
  return Array.isArray(r) ? r : r.accents;
}

/** Añade una voz de la biblioteca a «Mis voces» (ocupa un hueco de voz de tu plan; no genera audio ni gasta créditos). */
export async function elevenAddLibraryVoice(publicOwnerId: string, voiceId: string, name: string): Promise<string> {
  const { key } = elevenConfig();
  if (!key) throw new ElevenLabsError('ElevenLabs no está configurado.', 0, 'not_configured');
  const res = await call(`/v1/voices/add/${encodeURIComponent(publicOwnerId)}/${encodeURIComponent(voiceId)}`, { key, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_name: name.slice(0, 60) }) });
  voicesCache = null;
  return ((await res.json()) as { voice_id: string }).voice_id;
}

/* -------------------------------- proveedor -------------------------------- */

const isMexican = (v: ApiVoice) => /mexic/i.test(`${v.labels?.accent ?? ''} ${v.verified_languages?.map((l) => `${l.accent} ${l.locale}`).join(' ') ?? ''} ${v.name} ${v.description ?? ''}`);
const speaksSpanish = (v: ApiVoice) => /\bes\b|spanish|español|es-/i.test(`${v.labels?.language ?? ''} ${v.verified_languages?.map((l) => `${l.language} ${l.locale}`).join(' ') ?? ''}`) || isMexican(v);

export class ElevenLabsProvider implements NarrationProvider {
  readonly name = 'elevenlabs';
  readonly label = 'ElevenLabs (API de pago, premium)';
  // Énfasis real solo cuando lo marca el usuario (mayúsculas en v3/v4); etiquetas de interpretación en v3/v4;
  // ritmo por frase (speed 0,7–1,2); rango emocional por estabilidad. Ya masterizada: postproducción ligera.
  readonly capabilities: VoiceCapabilities = { emphasis: true, instructions: true, perSegmentRate: true, expressiveness: true, pauses: 'inserted', post: 'light', verify: 'report' };
  /** Modelos que rechazaron previous_text/next_text en esta sesión (se dejan de enviar). */
  private noStitch = new Set<string>();

  owns(voice: string) {
    return voice.startsWith('elevenlabs:');
  }

  private model(style: VoiceStyle): string {
    return style.model && /^eleven_/.test(style.model) ? style.model : elevenConfig().model;
  }

  estimateCost(chars: number, _seconds: number, style?: VoiceStyle): number {
    const c = elevenConfig();
    return (estimateElevenCredits(chars, style?.model || c.model) / 1000) * c.usdPer1k;
  }

  async catalog(): Promise<VoiceEntry[]> {
    const c = elevenConfig();
    const base = {
      provider: this.name,
      quality: 'premium' as const,
      paid: true,
      cost: `Se cobra en créditos de tu plan: ≈1 crédito por carácter (Flash: 0,5); un video de 60 s ≈ 900 créditos. Plan gratuito: 10 000 créditos/mes, solo uso no comercial y con atribución; los planes de pago incluyen licencia comercial. Referencia: ≈US$${c.usdPer1k.toFixed(2)} por 1000 créditos (ajusta ELEVENLABS_USD_PER_1K_CREDITS a tu plan).`,
      speed: '≈0,2–0,5 s por segundo de audio (en la nube)',
      capabilities: this.capabilities,
      models: ELEVEN_MODELS.map(({ id, name, note }) => ({ id, name, note })),
    };
    if (!c.key) {
      return [{ ...base, id: 'elevenlabs:setup', name: 'ElevenLabs · voces premium', locale: 'multi', gender: null, available: false, reason: 'Configura ELEVENLABS_API_KEY en .env (clave de https://elevenlabs.io/app/settings/api-keys) y reinicia la app.', description: 'Voces humanas premium con acento mexicano real (elige una voz mexicana de la biblioteca).' }];
    }
    let voices: ApiVoice[];
    try {
      voices = await elevenVoices();
    } catch (e) {
      return [{ ...base, id: 'elevenlabs:setup', name: 'ElevenLabs · voces premium', locale: 'multi', gender: null, available: false, reason: (e as Error).message, description: 'No se pudo leer tu catálogo de voces.' }];
    }
    const sorted = [...voices].sort((a, b) => Number(isMexican(b)) - Number(isMexican(a)) || Number(speaksSpanish(b)) - Number(speaksSpanish(a)) || a.name.localeCompare(b.name));
    return sorted.map((v) => {
      const accent = v.labels?.accent ?? v.verified_languages?.find((l) => l.accent)?.accent ?? null;
      return {
        ...base,
        id: `elevenlabs:${v.voice_id}`,
        name: `${v.name} · ElevenLabs${isMexican(v) ? ' (México)' : ''}`,
        locale: isMexican(v) ? 'es_MX' : 'multi',
        gender: v.labels?.gender === 'male' ? ('male' as const) : v.labels?.gender === 'female' ? ('female' as const) : null,
        available: true,
        reason: null,
        previewUrl: v.preview_url ?? null,
        description: [accent && `Acento: ${accent}`, v.labels?.age, v.labels?.use_case ?? v.labels?.description, v.category && `(${v.category})`].filter(Boolean).join(' · ') || 'Voz de tu cuenta de ElevenLabs.',
      };
    });
  }

  /** Lo que se envía a la API para una frase (también define su clave de caché). */
  request(seg: NarrationSegment, ctx: RenderContext) {
    const model = this.model(ctx.style);
    const info = modelInfo(model);
    const d = directionOf(ctx.style, ctx.language);
    let text = seg.spoken ?? seg.text;
    if (info.tags) {
      // Énfasis marcado por el usuario: mayúsculas (v3/v4 acentúan las palabras en mayúsculas)
      if (seg.userEmphasis) for (const w of seg.emphasis) if (w.length >= 3) text = text.replace(new RegExp(`(^|[^\\p{L}])(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}])`, 'u'), (_m, pre: string, word: string) => `${pre}${word.toUpperCase()}`);
      const tag = elevenTag(d, seg.role, seg.emotion);
      if (tag) text = `[${tag}] ${text}`;
    } else {
      // v2/flash: pausas internas con <break> (v3/v4 no lo admiten; usan la puntuación)
      for (const p of [...seg.innerPauses].reverse()) text = `${text.slice(0, p.at)}<break time="${(p.ms / 1000).toFixed(2)}s" /> ${text.slice(p.at)}`;
    }
    const settings = { ...elevenSettings(d, model, seg.energy), speed: round2(Math.max(0.7, Math.min(1.2, ctx.speed * seg.rate))) };
    const seed = 1000 + (seg.take ?? 0) * 7919;
    const languageCode = info.languageCode ? ctx.language : undefined;
    return { model, voiceId: ctx.voice.replace(/^elevenlabs:/, ''), text, settings, seed, languageCode, stitching: info.stitching && !this.noStitch.has(model) };
  }

  segmentKey(seg: NarrationSegment, ctx: RenderContext): string {
    const r = this.request(seg, ctx);
    // El texto vecino (contexto de entonación) no entra en la clave: editar una frase no invalida sus vecinas
    return hash(['el1', r.model, r.voiceId, r.text, r.settings, r.seed, r.languageCode ?? null, elevenConfig().outputFormat]);
  }

  async render(segments: NarrationSegment[], ctx: RenderContext): Promise<RenderResult> {
    const c = elevenConfig();
    if (!c.key) throw new ElevenLabsError('ElevenLabs no está configurado: añade ELEVENLABS_API_KEY a .env y reinicia la app.', 0, 'not_configured');
    if (ctx.voice === 'elevenlabs:setup') throw new ElevenLabsError('Elige una voz concreta de ElevenLabs.', 0, 'no_voice');
    const parts: Float32Array[] = [];
    for (const [k, seg] of segments.entries()) {
      const r = this.request(seg, ctx);
      const pcm = c.outputFormat.startsWith('pcm_');
      const x = await cached(this.segmentKey(seg, ctx), pcm ? 'wav' : 'mp3', async (out) => {
        const n = ctx.neighbors?.get(seg.index);
        const body: Record<string, unknown> = { text: r.text, model_id: r.model, voice_settings: r.settings, seed: r.seed, apply_text_normalization: 'auto' };
        if (r.languageCode) body.language_code = r.languageCode;
        if (r.stitching && n?.prev) body.previous_text = n.prev;
        if (r.stitching && n?.next) body.next_text = n.next;
        const send = () => call(`/v1/text-to-speech/${encodeURIComponent(r.voiceId)}?output_format=${c.outputFormat}`, { key: c.key!, method: 'POST', headers: { 'Content-Type': 'application/json', Accept: pcm ? 'audio/pcm' : 'audio/mpeg' }, body: JSON.stringify(body) });
        let res: Response;
        try {
          res = await send();
        } catch (e) {
          // Algunos modelos no aceptan el contexto de frases vecinas: se repite la MISMA petición sin él
          if (e instanceof ElevenLabsError && (e.status === 400 || e.status === 422) && /previous_text|next_text|stitch/i.test(e.message)) {
            this.noStitch.add(r.model);
            delete body.previous_text;
            delete body.next_text;
            res = await send();
          } else throw e;
        }
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length < 200) throw new ElevenLabsError('ElevenLabs devolvió un audio vacío.', res.status, 'empty_audio');
        fs.writeFileSync(out, pcm ? wavFromPcm16(bytes, Number(c.outputFormat.split('_')[1])) : bytes);
        const cost = Number(res.headers.get('character-cost') ?? res.headers.get('x-character-count') ?? NaN);
        ctx.onUsage?.({ provider: this.name, voice: ctx.voice, chars: r.text.length, credits: Number.isFinite(cost) ? cost : null });
      });
      parts.push(x);
      ctx.onProgress?.(k + 1, segments.length);
    }
    return { parts, pausesIncluded: false };
  }
}

export function estimateElevenCredits(chars: number, model: string): number {
  return Math.ceil(chars * modelInfo(model).creditsPerChar);
}

/** Envuelve PCM 16 bit mono en una cabecera WAV (los formatos pcm_* de la API llegan sin cabecera). */
export function wavFromPcm16(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const round2 = (v: number) => Math.round(v * 100) / 100;
