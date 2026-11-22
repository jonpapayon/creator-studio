import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(msg: string, data?: unknown): void;
  info(msg: string, data?: unknown): void;
  warn(msg: string, data?: unknown): void;
  error(msg: string, data?: unknown): void;
  child(scope: string): Logger;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const consoleLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';

/**
 * Logger con salida a consola y, opcionalmente, a un archivo JSONL por proyecto.
 * Los logs detallados (debug) siempre van al archivo.
 */
export function createLogger(scope: string, file?: string): Logger {
  if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (level: LogLevel, msg: string, data?: unknown) => {
    const ts = new Date().toISOString();
    if (file) {
      fs.appendFileSync(file, JSON.stringify({ ts, level, scope, msg, data }) + '\n');
    }
    if (ORDER[level] >= ORDER[consoleLevel]) {
      const line = `[${ts.slice(11, 19)}] ${level.toUpperCase().padEnd(5)} ${scope}: ${msg}`;
      const extra = data === undefined ? '' : ' ' + (typeof data === 'string' ? data : JSON.stringify(data));
      (level === 'error' ? console.error : console.log)(line + extra);
    }
  };
  return {
    debug: (m, d) => write('debug', m, d),
    info: (m, d) => write('info', m, d),
    warn: (m, d) => write('warn', m, d),
    error: (m, d) => write('error', m, d),
    child: (s) => createLogger(`${scope}:${s}`, file),
  };
}

export const rootLogger = createLogger('creator-studio');
