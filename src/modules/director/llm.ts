import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

/**
 * Proveedor de lenguaje intercambiable para el Director.
 * Cada etapa (brief, guion, storyboard) pide un objeto validado por un esquema Zod.
 */
export interface CreativeLLM {
  readonly name: string;
  generate<S extends z.ZodType>(opts: GenerateOptions<S>): Promise<z.infer<S>>;
}

export interface GenerateOptions<S extends z.ZodType> {
  label: string;
  system: string;
  user: string;
  schema: S;
  /** Imágenes JPEG que acompañan al texto, cada una precedida de su etiqueta (revisión visual de recursos). */
  images?: Array<{ label: string; jpeg: Buffer }>;
  effort?: 'low' | 'medium' | 'high';
}

export class LLMError extends Error {}

const MODEL = process.env.DIRECTOR_MODEL?.trim() || 'claude-opus-5-5';

/** Claude (Anthropic) con salida estructurada. Credenciales: ANTHROPIC_API_KEY o `ant auth login`. */
/** Precio de referencia (USD por millón de tokens) para estimar el coste del banco de pruebas. */
const PRICE: Record<string, { input: number; output: number }> = { 'claude-opus-5-5': { input: 4, output: 20 } };

export class ClaudeLLM implements CreativeLLM {
  readonly name = `claude:${MODEL}`;
  private client = new Anthropic();
  /** Uso acumulado de esta instancia (tokens y coste estimado). */
  readonly usage = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, fallbacks: 0 };

  async generate<S extends z.ZodType>(opts: GenerateOptions<S>): Promise<z.infer<S>> {
    let response;
    try {
      response = await this.client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: opts.effort ?? 'medium', format: zodOutputFormat(opts.schema) },
        system: opts.system,
        messages: [
          {
            role: 'user',
            content: opts.images?.length
              ? [
                  ...opts.images.flatMap((im) => [
                    { type: 'text' as const, text: im.label },
                    { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: im.jpeg.toString('base64') } },
                  ]),
                  { type: 'text' as const, text: opts.user },
                ]
              : opts.user,
          },
        ],
        // Si el modelo rechaza la petición, el servidor la repite con el modelo de respaldo adecuado
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new LLMError('Credenciales de Anthropic no válidas o caducadas (ANTHROPIC_API_KEY o `ant auth login`).');
      if (e instanceof Anthropic.RateLimitError) throw new LLMError('Límite de uso de la API de Anthropic alcanzado; reintenta en unos minutos.');
      if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) throw new LLMError('La cuenta de Anthropic no tiene crédito: recárgalo en Plans & Billing (console.anthropic.com) o usa el generador local (DIRECTOR_LLM=offline).');
      if (e instanceof Anthropic.APIError) throw new LLMError(`API de Anthropic (${e.status ?? 'sin estado'}): ${e.message}`);
      throw e;
    }
    const u = response.usage;
    const price = PRICE[MODEL] ?? PRICE['claude-opus-5-5']!;
    this.usage.calls++;
    this.usage.inputTokens += u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    this.usage.outputTokens += u.output_tokens;
    this.usage.costUsd += (u.input_tokens * price.input + u.output_tokens * price.output) / 1e6;
    if ((u.iterations ?? []).some((e) => e.type === 'fallback_message')) this.usage.fallbacks++;
    if (response.stop_reason === 'refusal') throw new LLMError(`El modelo rechazó generar ${opts.label}.`);
    if (response.stop_reason === 'max_tokens') throw new LLMError(`Respuesta truncada al generar ${opts.label}.`);
    if (response.parsed_output == null) throw new LLMError(`Salida no válida al generar ${opts.label}.`);
    return response.parsed_output as z.infer<S>;
  }
}

export function hasAnthropicCredentials(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim() || process.env.ANTHROPIC_PROFILE || hasCliProfile());
}

function hasCliProfile(): boolean {
  const home = process.env.HOME;
  if (!home) return false;
  // `ant auth login` guarda el perfil aquí; el SDK lo lee automáticamente.
  return fs.existsSync(`${home}/.config/anthropic/active_config`);
}
