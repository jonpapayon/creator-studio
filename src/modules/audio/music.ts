import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ffmpeg } from '../../shared/exec';
import { PATHS } from '../../shared/paths';
import type { Credit } from '../../shared/schemas';
import { readWav } from './wav';

/**
 * Biblioteca local de música. SOLO pistas aportadas por el usuario con licencia
 * compatible y documentada. No se descarga música de plataformas de streaming
 * (el AI Video Director, si no hay pistas, sintetiza su propia banda sonora: director/music-synth.ts).
 *
 * library/music/library.json:
 * [{ "id": "calm-01", "file": "calm-01.mp3", "title": "...", "artist": "...",
 *    "license": "CC BY 4.0", "sourceUrl": "https://...", "mood": "calm" }]
 */
export const MusicTrackSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  file: z.string(),
  title: z.string(),
  artist: z.string(),
  license: z.string().min(3),
  sourceUrl: z.string().optional(),
  attributionRequired: z.boolean().default(true),
  mood: z.string().optional(),
  /** Pista solo para pruebas automáticas (no se elige en producción). */
  testOnly: z.boolean().default(false),
});
export type MusicTrack = z.infer<typeof MusicTrackSchema>;

export const LIBRARY_FILE = path.join(PATHS.musicLibrary, 'library.json');

export function loadMusicLibrary(dir = PATHS.musicLibrary): { tracks: MusicTrack[]; problems: string[] } {
  const file = path.join(dir, 'library.json');
  if (!fs.existsSync(file)) return { tracks: [], problems: ['No existe library/music/library.json (música desactivada).'] };
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { tracks: [], problems: [`library.json inválido: ${(e as Error).message}`] };
  }
  const tracks: MusicTrack[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = MusicTrackSchema.safeParse(item);
    if (!r.success) {
      problems.push(`Pista ignorada (metadatos de licencia incompletos): ${JSON.stringify(item).slice(0, 80)}`);
      continue;
    }
    if (!fs.existsSync(path.join(dir, r.data.file))) {
      problems.push(`Pista ignorada (archivo no encontrado): ${r.data.file}`);
      continue;
    }
    tracks.push(r.data);
  }
  return { tracks, problems };
}

/** Selección determinista (misma entrada → misma pista) o la pista indicada en la configuración. */
export function chooseTrack(tracks: MusicTrack[], projectId: string, preferred: string | null, allowTestOnly = false): MusicTrack | null {
  const pool = tracks.filter((t) => allowTestOnly || !t.testOnly);
  if (preferred) return pool.find((t) => t.id === preferred) ?? null;
  if (pool.length === 0) return null;
  const h = crypto.createHash('md5').update(projectId).digest().readUInt32LE(0);
  return pool[h % pool.length]!;
}

export function trackCredit(t: MusicTrack): Credit {
  return { provider: 'library', assetId: t.id, kind: 'music', author: t.artist, sourceUrl: t.sourceUrl ?? t.file, license: t.license };
}

/** Decodifica la pista a PCM estéreo 48 kHz. */
export async function decodeTrack(t: MusicTrack, outWav: string, dir = PATHS.musicLibrary): Promise<Float32Array[]> {
  await ffmpeg(['-i', path.join(dir, t.file), '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', outWav]);
  return readWav(outWav).channels;
}
