import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from '../../shared/exec';
import { PATHS } from '../../shared/paths';
import { download } from './engine';

/**
 * Señales visuales baratas a partir de la miniatura del proveedor (sin dependencias: el ffmpeg de Remotion):
 *  - jpeg: miniatura normalizada a 384 px de ancho, para la revisión visual;
 *  - hash: dHash de 64 bits (detecta fotos casi iguales: misma sesión, mismo encuadre);
 *  - color: color medio (detecta secuencias monótonas).
 * Las miniaturas se guardan en cache/stock/thumbs; nunca se usan en el render.
 */
export interface VisualSignals {
  jpeg: Buffer;
  hash: string;
  color: [number, number, number];
}

const thumbDir = () => path.join(PATHS.stockCache, 'thumbs');

async function raw(file: string, filter: string, pixFmt: 'gray' | 'rgb24', bytes: number): Promise<Buffer> {
  const r = await ffmpeg(['-loglevel', 'error', '-i', file, '-frames:v', '1', '-vf', filter, '-f', 'image2pipe', '-c:v', 'rawvideo', '-pix_fmt', pixFmt, '-'], { binaryStdout: true });
  const b = r.stdoutBuffer ?? Buffer.alloc(0);
  if (b.length < bytes) throw new Error(`miniatura ilegible (${b.length} bytes)`);
  return b.subarray(0, bytes);
}

/** dHash: compara cada píxel con su vecino derecho en una imagen gris de 9×8. */
export function dHash(gray9x8: Buffer): string {
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (gray9x8[y * 9 + x]! > gray9x8[y * 9 + x + 1]! ? 1n : 0n);
  return bits.toString(16).padStart(16, '0');
}

export function hamming(a: string, b: string): number {
  let v = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (v) {
    n += Number(v & 1n);
    v >>= 1n;
  }
  return n;
}

export async function visualSignals(key: string, url: string): Promise<VisualSignals> {
  const dir = thumbDir();
  const src = path.join(dir, `${key}.src.jpg`);
  const jpg = path.join(dir, `${key}.jpg`);
  if (!fs.existsSync(jpg)) {
    if (!fs.existsSync(src)) await download(url, src);
    await ffmpeg(['-loglevel', 'error', '-i', src, '-vf', 'scale=384:-2', '-q:v', '5', jpg]);
    fs.rmSync(src, { force: true });
  }
  const [gray, rgb] = await Promise.all([raw(jpg, 'scale=9:8,format=gray', 'gray', 72), raw(jpg, 'scale=1:1', 'rgb24', 3)]);
  return { jpeg: fs.readFileSync(jpg), hash: dHash(gray), color: [rgb[0]!, rgb[1]!, rgb[2]!] };
}
