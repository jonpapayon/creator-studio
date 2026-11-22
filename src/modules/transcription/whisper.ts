import fs from 'node:fs';
import path from 'node:path';
import { ENV, whisperModelPath } from '../../shared/env';
import { run } from '../../shared/exec';

export interface WhisperToken {
  text: string;
  offsets: { from: number; to: number };
  p: number;
  id?: number;
}
export interface WhisperSegment {
  offsets: { from: number; to: number };
  text: string;
  tokens: WhisperToken[];
}
export interface WhisperRaw {
  result: { language: string };
  transcription: WhisperSegment[];
}

export function assertWhisperReady(model: string): void {
  if (!fs.existsSync(ENV.whisperCli)) {
    throw new Error(`whisper.cpp no está compilado (${ENV.whisperCli}). Ejecuta: npm run setup`);
  }
  if (!fs.existsSync(whisperModelPath(model))) {
    throw new Error(`Falta el modelo ${model}. Ejecuta: scripts/setup-whisper.sh ${model}`);
  }
}

/** Detecta el idioma con whisper (analiza los primeros 30 s). */
export async function detectLanguage(wav: string, model: string): Promise<{ language: string; probability: number } | null> {
  try {
    const r = await run(ENV.whisperCli, ['-m', whisperModelPath(model), '-f', wav, '-l', 'auto', '-dl', '-t', String(ENV.whisperThreads)]);
    const m = (r.stderr + r.stdout).match(/auto-detected language:\s*([a-z]{2,3})\s*\(p\s*=\s*([\d.]+)\)/);
    return m ? { language: m[1]!, probability: Number(m[2]) } : null;
  } catch {
    return null;
  }
}

/** Prompt inicial: favorece puntuación correcta y vocabulario del guion (nombres propios, términos). */
export function buildPrompt(script: string | null): string {
  const base = 'Hola, ¿qué tal? Hoy les quiero explicar algo sobre economía, negocios y tecnología.';
  if (!script) return base;
  const clean = script.replace(/[#*_>`\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${base} ${clean.slice(0, 280)}`;
}

export async function runWhisper(opts: {
  wav: string;
  outBase: string;
  model: string;
  language: string;
  prompt: string;
  onProgress?: (fraction: number) => void;
}): Promise<WhisperRaw> {
  fs.mkdirSync(path.dirname(opts.outBase), { recursive: true });
  await run(
    ENV.whisperCli,
    [
      '-m', whisperModelPath(opts.model),
      '-f', opts.wav,
      '-l', opts.language,
      '-t', String(ENV.whisperThreads),
      '-ojf',
      '-of', opts.outBase,
      '-pp',
      '--prompt', opts.prompt,
      // Suprime tokens de no-habla ([Música], (risas)...) para no generar subtítulos falsos.
      '-sns',
    ],
    {
      onStderrLine: (l) => {
        const m = l.match(/progress\s*=\s*(\d+)%/);
        if (m && opts.onProgress) opts.onProgress(Number(m[1]) / 100);
      },
    },
  );
  return JSON.parse(fs.readFileSync(`${opts.outBase}.json`, 'utf8')) as WhisperRaw;
}
