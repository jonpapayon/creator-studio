import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from '../../shared/exec';
import { PATHS } from '../../shared/paths';

/** Miniaturas de los videos terminados para la biblioteca: un fotograma por video, en caché (cache/posters). */
const inflight = new Map<string, Promise<string | null>>();

export function posterFor(video: string): Promise<string | null> {
  if (!fs.existsSync(video)) return Promise.resolve(null);
  const stat = fs.statSync(video);
  // La clave cambia si el video se vuelve a renderizar
  const key = crypto.createHash('sha1').update(`${video}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 20);
  const out = path.join(PATHS.cache, 'posters', `${key}.jpg`);
  if (fs.existsSync(out)) return Promise.resolve(out);
  const running = inflight.get(out);
  if (running) return running;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const job = ffmpeg(['-ss', '1.5', '-i', video, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', out])
    .then(() => (fs.existsSync(out) ? out : null))
    .catch(() => null)
    .finally(() => inflight.delete(out));
  inflight.set(out, job);
  return job;
}
