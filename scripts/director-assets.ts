/**
 * Selección de fotos de stock de un proyecto del Director, sin renderizar ni tocar la voz.
 *   npm run director:assets -- <id> [--scenes s1,s2] [--refresh] [--no-vision] [--pick s2=12345] [--apply]
 * --pick fija a mano un candidato de la escena (queda bloqueado: el sistema no lo reemplaza).
 * Sin --apply escribe una vista previa en qa/assets.json + qa/assets.html (assets.json no cambia).
 * --refresh vuelve a elegir las escenas indicadas (o todas) aunque su búsqueda no haya cambiado; las fijadas se respetan.
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveAssets, type SceneAsset, scenesNeedingAssets } from '../src/modules/director/assets';
import { directorPaths } from '../src/modules/director/store';
import { StoryboardSchema, VideoRequestSchema } from '../src/shared/storyboard';

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--'));
if (!id) {
  console.error('Uso: npm run director:assets -- <id> [--scenes s1,s2] [--refresh] [--no-vision] [--apply]');
  process.exit(1);
}
const flag = (f: string) => args.includes(f);
const sceneArg = args[args.indexOf('--scenes') + 1];
const only = flag('--scenes') && sceneArg ? sceneArg.split(',') : args.includes('--pick') ? args[args.indexOf('--pick') + 1]!.split(',').map((x) => x.split('=')[0]!) : null;

const p = directorPaths(id);
const storyboard = StoryboardSchema.parse(JSON.parse(fs.readFileSync(p.storyboard, 'utf8')));
const request = VideoRequestSchema.parse(JSON.parse(fs.readFileSync(p.request, 'utf8')));
const previous: SceneAsset[] = fs.existsSync(p.assets) ? JSON.parse(fs.readFileSync(p.assets, 'utf8')) : [];
const pins = Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '--pick' ? a.split(',').map((x) => x.split('=') as [string, string]) : [])));
const scenes = scenesNeedingAssets(storyboard.scenes).filter((s) => !only || only.includes(s.id));
const warnings: string[] = [];

const assets = await resolveAssets({
  projectId: id,
  projectDir: p.dir,
  scenes,
  format: request.format,
  storyboard,
  previous,
  refresh: flag('--refresh') ? scenes.map((s) => s.id) : [],
  pins,
  vision: flag('--no-vision') ? false : undefined,
  warn: (m) => {
    warnings.push(m);
    console.warn(`⚠ ${m}`);
  },
  info: (m) => console.log(m),
});
// Conserva las escenas que no se han tocado
const merged = [...previous.filter((a) => !assets.some((b) => b.sceneId === a.sceneId) && !scenes.some((s) => s.id === a.sceneId)), ...assets];

const qaDir = path.join(p.dir, 'qa');
fs.mkdirSync(qaDir, { recursive: true });
fs.writeFileSync(path.join(qaDir, 'assets.json'), JSON.stringify(merged, null, 2));
if (flag('--apply')) fs.writeFileSync(p.assets, JSON.stringify(merged, null, 2));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const card = (a: SceneAsset) => {
  const scene = storyboard.scenes.find((s) => s.id === a.sceneId);
  const cands = (a.candidates ?? [])
    .map((c) => {
      const chosen = c.id === a.credit.assetId;
      return `<figure class="${chosen ? 'chosen' : ''}${c.rejected ? ' rejected' : ''}">${c.preview ? `<img src="${esc(c.preview)}">` : ''}<figcaption><b>${c.score.toFixed(1)}</b> ${chosen ? '✓ elegida' : c.rejected ? `✕ ${esc(c.rejected)}` : ''}<br>${esc(c.why)}<br><a href="${esc(c.pageUrl)}">${esc(c.author)}</a></figcaption></figure>`;
    })
    .join('');
  return `<section><h2>${a.sceneId} · ${esc(scene?.onScreenText ?? '')}</h2><p class="n">«${esc(scene?.narration ?? '')}»</p>${a.brief ? `<p><b>Debe verse:</b> ${esc(a.brief.see)} · <b>${a.brief.need}</b> · ${a.brief.approach}</p>` : ''}<p><b>Elegida:</b> <img class="pick" src="../${esc(a.file)}"> ${a.score != null ? `${a.score.toFixed(1)}/10 — ` : ''}${esc(a.why ?? 'reutilizada (sin cambios)')}</p><div class="grid">${cands}</div></section>`;
};
const html = `<!doctype html><meta charset="utf-8"><title>Recursos · ${esc(storyboard.title)}</title><style>
body{font:14px/1.4 system-ui;margin:24px;background:#f4f1ea;color:#222}h2{margin:28px 0 4px}.n{color:#666;margin:0 0 8px}
.grid{display:flex;gap:10px;flex-wrap:wrap}figure{margin:0;width:200px;background:#fff;padding:6px;border-radius:6px;border:2px solid transparent}
figure img{width:100%;border-radius:4px}figure.chosen{border-color:#FF5A1F}figure.rejected{opacity:.45}figcaption{font-size:12px}
img.pick{height:90px;vertical-align:middle;border-radius:4px}.w{background:#fff3cd;padding:8px 12px;border-radius:6px}</style>
<h1>Recursos · ${esc(storyboard.title)}</h1>${flag('--apply') ? '<p>Aplicado a assets.json.</p>' : '<p>Vista previa: assets.json no ha cambiado (usa --apply).</p>'}
${warnings.length ? `<div class="w">${warnings.map(esc).join('<br>')}</div>` : ''}
${merged.filter((a) => scenes.some((s) => s.id === a.sceneId)).map(card).join('')}`;
fs.writeFileSync(path.join(qaDir, 'assets.html'), html);
console.log(`\nHoja: ${path.join(qaDir, 'assets.html')}${flag('--apply') ? ' · aplicado a assets.json' : ' · vista previa (sin --apply)'}`);
