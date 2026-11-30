/**
 * Genera material de prueba 100% autorizado:
 *  - Narración en español mexicano con la voz del sistema macOS (say -v Paulina).
 *  - Imagen del presentador: video de una persona hablando del proveedor de stock configurado (Pixabay/Pexels, con licencia)
 *    o, si no, fotogramas sintéticos con reloj de tiempo (para verificar sincronía de cortes).
 *
 *   node --import tsx scripts/make-sample.ts [--out tests/fixtures/generated] [--synthetic]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { ENV } from '../src/shared/env';
import { ffmpeg } from '../src/shared/exec';
import { ROOT } from '../src/shared/paths';
import { createStockProvider } from '../src/modules/stock/factory';

export const SAMPLE_SCRIPT = [
  'Imagina que eres pescador y quieres comprar manzanas.',
  '[[slnc 1300]]',
  '¿Cómo lo harías si no existiera el dinero?',
  'Antes del dinero existía el trueque. El pescador cambiaba pescado por manzanas.',
  'Pero había un problema: el el agricultor no siempre quería pescado.',
  '[[slnc 1100]]',
  'El dinero no tiene valor por',
  '[[slnc 600]]',
  'El dinero no tiene valor por sí mismo; tiene valor porque todos confiamos en él.',
  'Por ejemplo, si un kilo de manzanas cuesta 50 pesos y sube a 60 pesos, el precio aumentó un 20 por ciento.',
  '[[slnc 900]]',
  'Primero, el dinero facilita el comercio. Segundo, permite ahorrar.',
  'En resumen, el dinero es una herramienta para intercambiar valor.',
].join(' ');

/** Texto del guion (sin comandos de pausa ni errores), para probar la alineación con guion. */
export const SAMPLE_SCRIPT_CLEAN = `# El origen del dinero

Imagina que eres pescador y quieres comprar manzanas. ¿Cómo lo harías si no existiera el dinero?
Antes del dinero existía el trueque. El pescador cambiaba pescado por manzanas.
Pero había un problema: el agricultor no siempre quería pescado.
El dinero no tiene valor por sí mismo; tiene valor porque todos confiamos en él.
Por ejemplo, si un kilo de manzanas cuesta 50 pesos y sube a 60 pesos, el precio aumentó un 20 por ciento.
Primero, el dinero facilita el comercio. Segundo, permite ahorrar.
En resumen, el dinero es una herramienta para intercambiar valor.
`;

async function syntheticFrames(dir: string, seconds: number, fpsImg: number): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  const n = Math.ceil(seconds * fpsImg);
  for (let i = 0; i < n; i++) {
    const t = i / fpsImg;
    const hue = 205 + 10 * Math.sin(t / 6);
    const sway = 12 * Math.sin(t * 1.3);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},18%,30%)"/><stop offset="1" stop-color="hsl(${hue},14%,14%)"/></linearGradient></defs>
      <rect width="1080" height="1920" fill="url(#g)"/>
      <rect x="120" y="260" width="840" height="10" fill="#B88A53" opacity="0.5"/>
      <ellipse cx="${540 + sway}" cy="700" rx="190" ry="235" fill="#d8b49a"/>
      <path d="M ${170 + sway} 1500 Q ${540 + sway} 930 ${910 + sway} 1500 L ${980 + sway} 1920 L ${100 + sway} 1920 Z" fill="#2b3a46"/>
      <text x="540" y="1700" font-family="Helvetica" font-size="64" fill="#F1EDE3" text-anchor="middle" opacity="0.7">t = ${t.toFixed(1)} s</text>
    </svg>`;
    await sharp(Buffer.from(svg)).png({ compressionLevel: 1 }).toFile(path.join(dir, `f${String(i).padStart(5, '0')}.png`));
  }
}

/** Presentador de prueba: video de una persona hablando, del proveedor de stock configurado (con licencia). */
async function stockPresenter(dest: string, seconds: number): Promise<boolean> {
  const provider = createStockProvider();
  if (!provider.available) return false;
  const assets = await provider.searchVideos('woman talking to camera', { orientation: 'portrait', perPage: 30 }).catch(() => []);
  const ok = (w: number, h: number) => (h > w ? w >= 1080 : h >= 1080);
  const ranked = assets
    .filter((a) => /\b(talking|speaking|speaks|vlog|vlogger|interview|presenter)\b/i.test(a.description) && /\b(woman|man|girl|person|people)\b/i.test(a.description) && (a.duration ?? 0) >= Math.min(15, seconds))
    .flatMap((a) => a.files.filter((f) => ok(f.width, f.height) && (f.size ?? 0) < 80e6).map((f) => ({ a, f })))
    .sort((x, y) => Number(y.f.height > y.f.width) - Number(x.f.height > x.f.width) || (x.f.size ?? 0) - (y.f.size ?? 0));
  const pick = ranked[0];
  if (!pick) return false;
  const res = await fetch(pick.f.url);
  if (!res.ok) return false;
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  fs.writeFileSync(dest + '.credit.json', JSON.stringify({ provider: pick.a.provider, id: pick.a.id, author: pick.a.author, url: pick.a.pageUrl, license: pick.a.license }, null, 2));
  return true;
}

export async function makeSample(outDir: string, opts: { synthetic?: boolean } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const wav22 = path.join(outDir, 'narracion-22k.wav');
  execFileSync('say', ['-v', 'Paulina', '-r', '175', '--file-format=WAVE', '--data-format=LEI16@22050', '-o', wav22, SAMPLE_SCRIPT]);
  const durRaw = execFileSync(ENV.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav22], { env: { ...process.env, DYLD_LIBRARY_PATH: ENV.ffmpegLibDir ?? '' } }).toString();
  const seconds = Number(durRaw) + 1.5;

  const presenter = path.join(outDir, 'presenter.mp4');
  let source: string[];
  let usedStock = false;
  if (!opts.synthetic && (fs.existsSync(presenter) || (await stockPresenter(presenter, seconds)))) {
    usedStock = true;
    // Bucle del video del presentador si es más corto que la narración
    source = ['-stream_loop', '-1', '-i', presenter];
  } else {
    const frames = path.join(outDir, 'frames');
    if (!fs.existsSync(path.join(frames, 'f00000.png'))) await syntheticFrames(frames, seconds, 2);
    source = ['-framerate', '2', '-i', path.join(frames, 'f%05d.png')];
  }
  const mp4 = path.join(outDir, 'muestra-01.mp4');
  // Silencio inicial de 0.8 s (como al pulsar grabar) + narración
  await ffmpeg([
    ...source,
    '-i', wav22,
    '-filter_complex', `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p[v];[1:a]adelay=800:all=1,aresample=48000,apad[a]`,
    '-map', '[v]', '-map', '[a]',
    '-t', seconds.toFixed(2),
    '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    mp4,
  ]);
  // Variantes para pruebas: MOV y archivo sin audio
  const mov = path.join(outDir, 'muestra-02.mov');
  await ffmpeg(['-i', mp4, '-t', '6', '-c', 'copy', mov]);
  const mute = path.join(outDir, 'sin-audio.mp4');
  await ffmpeg(['-i', mp4, '-t', '4', '-an', '-c:v', 'copy', mute]);
  fs.writeFileSync(path.join(outDir, 'muestra-01.md'), SAMPLE_SCRIPT_CLEAN);
  return { mp4, mov, mute, script: path.join(outDir, 'muestra-01.md'), seconds, usedStock };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { out: { type: 'string' }, synthetic: { type: 'boolean' } } });
  const out = path.resolve(values.out ?? path.join(ROOT, 'tests', 'fixtures', 'generated'));
  makeSample(out, { synthetic: values.synthetic }).then((r) => console.log(JSON.stringify(r, null, 2)));
}
