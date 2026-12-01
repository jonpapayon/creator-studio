/**
 * QA visual del sistema de diseño común: renderiza fotogramas de un proyecto del Smart Video Editor con su marca
 * y con marcas derivadas de estilos del Director.
 *   npx tsx scripts/brand-stills.ts projects/<id> [--brands jonatan-constantino,style:brutalist-signal] [--at 0.5,14.5,25] [--out dir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { renderStill, selectComposition } from '@remotion/renderer';
import { getBundle, openRenderBrowser } from '../src/modules/rendering/remotion-render';
import { startFileServer } from '../src/modules/rendering/file-server';
import { loadBrand } from '../src/shared/brand-loader';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { brands: { type: 'string', default: 'jonatan-constantino,style:brutalist-signal' }, at: { type: 'string', default: '1,14.5,25,31,35.5' }, out: { type: 'string' } } });
const dir = path.resolve(positionals[0] ?? '');
const edl = JSON.parse(fs.readFileSync(path.join(dir, 'edit', 'edit-decision-list.json'), 'utf8'));
const out = path.resolve(values.out ?? path.join(dir, 'brand-stills'));
fs.mkdirSync(out, { recursive: true });
const serveUrl = await getBundle();
const browser = await openRenderBrowser();
const server = await startFileServer(dir);
try {
  for (const id of values.brands.split(',')) {
    const inputProps = { edl, brand: loadBrand(id), baseUrl: server.url };
    const composition = await selectComposition({ serveUrl, id: 'CreatorStudioMain', inputProps, puppeteerInstance: browser });
    for (const t of values.at.split(',').map(Number)) {
      const file = path.join(out, `${id.replace(':', '-')}-${t}s.png`);
      await renderStill({ serveUrl, composition, inputProps, frame: Math.min(composition.durationInFrames - 1, Math.round(t * 30)), output: file, puppeteerInstance: browser });
      console.log(file);
    }
  }
} finally {
  await server.close();
  await browser.close({ silent: true });
}
