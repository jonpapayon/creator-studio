/**
 * QA visual del AI Video Director: renderiza un fotograma por escena (y por estilo) de un timeline
 * y una hoja de contactos (index.html). No genera audio ni video: sirve para revisar los sistemas de estilo.
 *
 *   npx tsx scripts/director-stills.ts <timeline.json> [--styles a,b|all] [--at 0.75] [--out dir]
 *
 * Las imágenes del timeline se resuelven contra la carpeta del timeline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { renderStill, selectComposition } from '@remotion/renderer';
import { getBundle, openRenderBrowser } from '../src/modules/rendering/remotion-render';
import { startFileServer } from '../src/modules/rendering/file-server';
import { type DirectorTimeline } from '../src/shared/storyboard';
import { STYLES } from '../src/shared/director-styles';
import { lookupStyle } from '../src/modules/director/style-registry';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { styles: { type: 'string' }, at: { type: 'string', default: '0.75' }, out: { type: 'string' } },
});
const file = positionals[0];
if (!file) throw new Error('Uso: director-stills <timeline.json> [--styles a,b] [--at 0.75] [--out dir]');
const base: DirectorTimeline = JSON.parse(fs.readFileSync(file, 'utf8'));
// Sin --styles: el estilo del propio video. «--styles all»: todos los integrados.
const styles: string[] = !values.styles ? [base.style] : values.styles === 'all' ? Object.keys(STYLES) : values.styles.split(',').map((s) => s.trim());
const at = Number(values.at);
const out = path.resolve(values.out ?? path.join(path.dirname(file), 'stills'));
fs.mkdirSync(out, { recursive: true });

const serveUrl = await getBundle();
const browser = await openRenderBrowser();
const server = await startFileServer(path.dirname(path.resolve(file)));
const sheet: string[] = [];
try {
  for (const style of styles) {
    const st = base.styles?.[style] ?? lookupStyle(style);
    if (!st) throw new Error(`Estilo desconocido: ${style}`);
    const timeline = { ...base, style, styles: { ...base.styles, [style]: st } };
    const inputProps = { timeline, baseUrl: server.url };
    const composition = await selectComposition({ serveUrl, id: 'DirectorMain', inputProps, puppeteerInstance: browser });
    const frames: string[] = [];
    for (const [i, ts] of timeline.scenes.entries()) {
      const frame = ts.startFrame + Math.round(ts.durationInFrames * at);
      const png = path.join(out, `${style}-${String(i + 1).padStart(2, '0')}.png`);
      await renderStill({ composition, serveUrl, inputProps, frame, output: png, puppeteerInstance: browser, scale: 0.5 });
      frames.push(png);
      console.log(`${style} · escena ${i + 1} (${ts.scene.composition}) → ${path.basename(png)}`);
    }
    sheet.push(`<h2>${style}</h2><div>${frames.map((f, i) => `<figure><img src="${path.basename(f)}"><figcaption>${i + 1} · ${timeline.scenes[i]!.scene.composition}</figcaption></figure>`).join('')}</div>`);
  }
  const html = `<!doctype html><meta charset="utf-8"><title>Director · estilos</title><style>body{font:14px system-ui;background:#222;color:#eee;margin:24px}div{display:flex;gap:10px;overflow-x:auto}figure{margin:0}img{height:480px;display:block}figcaption{padding:4px 0}</style>${sheet.join('')}`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  console.log(`Hoja de contactos: ${path.join(out, 'index.html')}`);
} finally {
  await server.close();
  await browser.close({ silent: true }).catch(() => {});
}
