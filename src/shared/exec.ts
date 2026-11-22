import { spawn } from 'node:child_process';
import { ENV } from './env';
import type { Logger } from './logger';

export interface RunOptions {
  cwd?: string;
  logger?: Logger;
  /** Recibe cada línea de stderr (FFmpeg y whisper informan progreso por stderr). */
  onStderrLine?: (line: string) => void;
  onStdoutLine?: (line: string) => void;
  signal?: AbortSignal;
  /** Si se define, stdout se acumula como Buffer (para PCM binario). */
  binaryStdout?: boolean;
  input?: Buffer;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  stdoutBuffer?: Buffer;
}

export class CommandError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

function envFor(cmd: string): NodeJS.ProcessEnv {
  // El ffmpeg incluido con Remotion carga dylibs junto al binario.
  if (ENV.ffmpegLibDir && cmd.startsWith(ENV.ffmpegLibDir)) {
    return { ...process.env, DYLD_LIBRARY_PATH: ENV.ffmpegLibDir };
  }
  return process.env;
}

/** Ejecuta un proceso sin shell (sin riesgo de inyección) y devuelve su salida. */
export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    opts.logger?.debug(`$ ${cmd} ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);
    const child = spawn(cmd, args, { cwd: opts.cwd, env: envFor(cmd), signal: opts.signal });
    const outChunks: Buffer[] = [];
    let stdout = '';
    let stderr = '';
    let errBuf = '';
    let outBuf = '';
    child.stdout.on('data', (d: Buffer) => {
      if (opts.binaryStdout) {
        outChunks.push(d);
        return;
      }
      const s = d.toString();
      stdout += s;
      if (opts.onStdoutLine) {
        outBuf += s;
        const lines = outBuf.split(/\r?\n/);
        outBuf = lines.pop() ?? '';
        lines.forEach(opts.onStdoutLine);
      }
    });
    child.stderr.on('data', (d: Buffer) => {
      const s = d.toString();
      if (stderr.length < 2_000_000) stderr += s;
      if (opts.onStderrLine) {
        errBuf += s;
        const lines = errBuf.split(/\r|\n/);
        errBuf = lines.pop() ?? '';
        lines.filter(Boolean).forEach(opts.onStderrLine);
      }
    });
    child.on('error', reject);
    if (opts.input) {
      child.stdin.end(opts.input);
    }
    child.on('close', (code) => {
      const res: RunResult = { code: code ?? -1, stdout, stderr };
      if (opts.binaryStdout) res.stdoutBuffer = Buffer.concat(outChunks);
      if (code === 0) resolve(res);
      else
        reject(
          new CommandError(
            `${cmd.split('/').pop()} terminó con código ${code}: ${stderr.trim().split('\n').slice(-4).join(' | ')}`,
            code ?? -1,
            stderr,
          ),
        );
    });
  });
}

/** FFmpeg con flags por defecto seguros y reporte de progreso en segundos. */
export function ffmpeg(
  args: string[],
  opts: RunOptions & { onTime?: (seconds: number) => void } = {},
): Promise<RunResult> {
  const onStderrLine = (line: string) => {
    opts.onStderrLine?.(line);
    if (opts.onTime) {
      const m = line.match(/time=(\d+):(\d+):(\d+\.\d+)/);
      if (m) opts.onTime(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
    }
  };
  return run(ENV.ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], { ...opts, onStderrLine });
}

export function ffprobeJson<T = unknown>(file: string, opts: RunOptions = {}): Promise<T> {
  return run(
    ENV.ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    opts,
  ).then((r) => JSON.parse(r.stdout) as T);
}
