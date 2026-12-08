/**
 * Prepara Creator Studio en este Mac SIN tocar instalaciones globales:
 *  1. Comprueba Node, FFmpeg incluido con Remotion, Swift y cmake.
 *  2. Copia las fuentes de marca (OFL) a public/fonts.
 *  3. Compila whisper.cpp en ./vendor y descarga el modelo en ./models.
 *  4. Compila el detector de rostros (Apple Vision) en ./bin.
 *  5. Localiza Google Chrome o descarga Chrome for Testing (dentro de node_modules) para el render.
 *  6. Inicializa la base de datos y crea .env desde .env.example si no existe.
 *
 *   npm run setup                # modelo por defecto (WHISPER_MODEL o base-q5_1)
 *   npm run setup -- small-q5_1  # otro modelo
 */
import { EXTRA_FONTS } from '../src/shared/styles-extended';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../src/shared/env';
import { PATHS, ROOT } from '../src/shared/paths';
import { getDb } from '../src/modules/database/db';
import { resolveBrowser } from '../src/modules/rendering/remotion-render';

const ok = (m: string) => console.log(`✔ ${m}`);
const warn = (m: string) => console.log(`⚠ ${m}`);
const step = (m: string) => console.log(`\n— ${m}`);

async function main() {
  const model = process.argv[2] ?? ENV.whisperModel;
  step('Entorno');
  const [major, minor] = process.versions.node.split('.').map(Number) as [number, number];
  if (major < 22 || (major === 22 && minor < 13)) throw new Error(`Node ${process.versions.node} es demasiado antiguo (se requiere >= 22.13 por node:sqlite).`);
  ok(`Node ${process.versions.node} (${process.arch})`);
  try {
    const v = execFileSync(ENV.ffmpeg, ['-hide_banner', '-version'], { env: { ...process.env, DYLD_LIBRARY_PATH: ENV.ffmpegLibDir ?? '' } }).toString().split('\n')[0];
    ok(`FFmpeg: ${v} (${ENV.ffmpeg})`);
  } catch {
    throw new Error('No se encontró FFmpeg. Ejecuta npm install (Remotion incluye FFmpeg) o define FFMPEG_PATH.');
  }

  step('Fuentes de marca (licencia OFL)');
  fs.mkdirSync(path.join(PATHS.publicDir, 'fonts'), { recursive: true });
  const fonts: Array<[string, string]> = [
    ...[400, 600, 700, 800].map((w): [string, string] => [`@fontsource/inter/files/inter-latin-${w}-normal.woff2`, `inter-${w}.woff2`]),
    ['@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2', 'dm-serif-display-400.woff2'],
    ['@fontsource/dm-serif-display/files/dm-serif-display-latin-400-italic.woff2', 'dm-serif-display-400-italic.woff2'],
    // Estilos del AI Video Director (Editorial Brutalist, Digital Systems)
    ...[500, 700].map((w): [string, string] => [`@fontsource/space-grotesk/files/space-grotesk-latin-${w}-normal.woff2`, `space-grotesk-${w}.woff2`]),
    ...[400, 700].map((w): [string, string] => [`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`, `jetbrains-mono-${w}.woff2`]),
    // Sistema de estilos ampliado (Swiss, Kinetic, Premium, Minimal, Retro, 3D, Creator, Experimental, Collage)
    ['@fontsource/inter/files/inter-latin-300-normal.woff2', 'inter-300.woff2'],
    ['@fontsource/anton/files/anton-latin-400-normal.woff2', 'anton-400.woff2'],
    ...[300, 600].map((w): [string, string] => [`@fontsource/fraunces/files/fraunces-latin-${w}-normal.woff2`, `fraunces-${w}.woff2`]),
    ...[400, 600].map((w): [string, string] => [`@fontsource/fraunces/files/fraunces-latin-${w}-italic.woff2`, `fraunces-${w}-italic.woff2`]),
    ...[700, 800].map((w): [string, string] => [`@fontsource/syne/files/syne-latin-${w}-normal.woff2`, `syne-${w}.woff2`]),
    ...[400, 700].map((w): [string, string] => [`@fontsource/space-mono/files/space-mono-latin-${w}-normal.woff2`, `space-mono-${w}.woff2`]),
    ...[500, 800].map((w): [string, string] => [`@fontsource/unbounded/files/unbounded-latin-${w}-normal.woff2`, `unbounded-${w}.woff2`]),
  ];
  for (const f of EXTRA_FONTS) {
    for (const w of f.weights) fonts.push([`@fontsource/${f.slug}/files/${f.slug}-latin-${w}-normal.woff2`, `${f.slug}-${w}.woff2`]);
    for (const w of f.italics ?? []) fonts.push([`@fontsource/${f.slug}/files/${f.slug}-latin-${w}-italic.woff2`, `${f.slug}-${w}-italic.woff2`]);
  }
  for (const [src, dst] of fonts) {
    const to = path.join(PATHS.publicDir, 'fonts', dst);
    if (!fs.existsSync(to)) fs.copyFileSync(path.join(ROOT, 'node_modules', src), to);
  }
  ok('public/fonts listo');

  step(`whisper.cpp + modelo ${model}`);
  const r = spawnSync(path.join(ROOT, 'scripts', 'setup-whisper.sh'), [model], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Falló la compilación de whisper.cpp (¿Xcode Command Line Tools y cmake instalados?).');
  ok('whisper.cpp listo');

  step('Detector de rostros (Apple Vision)');
  const bin = path.join(PATHS.bin, 'face-detect');
  if (!fs.existsSync(bin)) {
    fs.mkdirSync(PATHS.bin, { recursive: true });
    const s = spawnSync('swiftc', ['-O', path.join(ROOT, 'native', 'face-detect.swift'), '-o', bin], { stdio: 'inherit' });
    if (s.status !== 0) warn('No se pudo compilar el detector de rostros: se usará encuadre central.');
    else ok('bin/face-detect compilado');
  } else ok('bin/face-detect ya existe');

  step('Navegador de render');
  const b = await resolveBrowser();
  ok(`Navegador: ${b.path} (${b.chromeMode})`);

  step('Base de datos y configuración');
  getDb();
  ok('database/creator-studio.sqlite');
  for (const d of [PATHS.inbox, PATHS.processing, PATHS.done, PATHS.exports, PATHS.projects, PATHS.musicLibrary, PATHS.stockCache]) fs.mkdirSync(d, { recursive: true });
  const env = path.join(ROOT, '.env');
  if (!fs.existsSync(env)) {
    fs.copyFileSync(path.join(ROOT, '.env.example'), env);
    ok('.env creado desde .env.example (añade tu PIXABAY_API_KEY)');
  } else ok('.env existente conservado');
  const key = ENV.stockProvider === 'pexels' ? ENV.pexelsApiKey : ENV.pixabayApiKey;
  if (!key) warn(`${ENV.stockProvider.toUpperCase()}_API_KEY vacía: el B-roll de stock quedará desactivado hasta configurarla.`);

  console.log('\nListo. Prueba: npm run process -- --input ./videos/pendientes/mi-video.mp4');
}

main().catch((e) => {
  console.error(`\n✖ ${(e as Error).message}`);
  process.exit(1);
});
