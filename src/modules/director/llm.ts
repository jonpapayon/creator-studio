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
  generate<S extends z.ZodType>(opts: { label: string; system: string; user: string; schema: S }): Promise<z.infer<S>>;
}

export class LLMError extends Error {}

const MODEL = process.env.DIRECTOR_MODEL?.trim() || 'claude-opus-5-5';

/** Claude (Anthropic) con salida estructurada. Credenciales: ANTHROPIC_API_KEY o `ant auth login`. */
export class ClaudeLLM implements CreativeLLM {
  readonly name = `claude:${MODEL}`;
  private client = new Anthropic();

  async generate<S extends z.ZodType>(opts: { label: string; system: string; user: string; schema: S }): Promise<z.infer<S>> {
    let response;
    try {
      response = await this.client.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: 'medium', format: zodOutputFormat(opts.schema) },
        system: opts.system,
        messages: [{ role: 'user', content: opts.user }],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new LLMError('Credenciales de Anthropic no válidas o caducadas (ANTHROPIC_API_KEY o `ant auth login`).');
      if (e instanceof Anthropic.RateLimitError) throw new LLMError('Límite de uso de la API de Anthropic alcanzado; reintenta en unos minutos.');
      if (e instanceof Anthropic.APIError) throw new LLMError(`API de Anthropic (${e.status ?? 'sin estado'}): ${e.message}`);
      throw e;
    }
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
