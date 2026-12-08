/**
 * Importa efectos de sonido a library/sfx (fuera de Git).
 *   npm run sfx:import -- <carpeta> [--per-type 12] [--dry] [--license "texto"]
 * Pensado para el paquete gratuito Sonniss GDC Game Audio Bundle (descomprimido): se clasifica por nombre de archivo
 * y carpeta, se filtra por duración y se normaliza. También vale una carpeta propia con subcarpetas whoosh/, click/…
 */
import fs from 'node:fs';
import path from 'node:path';
import { importSfxLibrary, SFX_DIR, SFX_KINDS } from '../src/modules/director/sfx-library';

const args = process.argv.slice(2);
const from = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--per-type' && args[args.indexOf(a) - 1] !== '--license');
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
if (!from || !fs.existsSync(from) || !fs.statSync(from).isDirectory()) {
  console.error('Uso: npm run sfx:import -- <carpeta con sonidos> [--per-type 12] [--dry] [--license "texto"]');
  process.exit(1);
}
const index = await importSfxLibrary({ from: path.resolve(from), perKind: Number(opt('--per-type') ?? 12), license: opt('--license'), dryRun: args.includes('--dry'), log: (m) => console.log(m) });
console.log('');
for (const k of SFX_KINDS) {
  const list = index.items.filter((x) => x.kind === k);
  console.log(`${k.padEnd(7)} ${String(list.length).padStart(2)}  ${list.slice(0, 3).map((x) => path.basename(x.source)).join(' · ')}`);
}
const missing = SFX_KINDS.filter((k) => !index.items.some((x) => x.kind === k));
if (missing.length) console.log(`\nSin muestras para: ${missing.join(', ')} (en sfxMode auto se sintetizan).`);
console.log(args.includes('--dry') ? '\nVista previa (--dry): no se ha escrito nada.' : `\nBiblioteca: ${SFX_DIR} · usa sfxMode "auto" en request.json (o en la app) para oírla.`);
process.exit(0);
