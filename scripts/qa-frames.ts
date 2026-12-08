/**
 * QA visual de un proyecto del Director: fotogramas reales de cada escena (entrada, medio, salida),
 * hoja de revisión y comprobaciones automáticas por píxeles.
 *
 *   npm run qa:frames -- <id> [--scenes s3,s7] [--no-checks] [--free-voice]
 *
 * Salida: projects/director/<id>/qa/ (index.html, qa.json, timeline.json para qa:studio).
 *
 * Voz: nunca genera voz de pago. Si la narración coincide con la del último render se usan sus frases en caché
 * (tiempos exactos); si cambió y la voz es de pago, la línea de tiempo se prepara con una voz local gratuita
 * (tiempos aproximados, se avisa). --free-voice fuerza la voz gratuita.
 *
 * Comprobaciones (por escena, a mitad y al final):
 *  - choque fondo/contenido: píxeles del contenido que caen sobre formas marcadas del fondo;
 *  - desborde: contenido por debajo del área segura (franja de subtítulos e interfaz de las apps).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { renderStill, selectComposition } from '@remotion/renderer';
import { getBundle, openRenderBrowser } from '../src/modules/rendering/remotion-render';
import { startFileServer } from '../src/modules/rendering/file-server';
import { prepareTimeline, narrationScenes } from '../src/modules/director/pipeline';
import { directorPaths } from '../src/modules/director/store';
import { voiceCatalog } from '../src/modules/director/narration/engine';
import { readJson } from '../src/modules/projects/store';
import { createLogger } from '../src/shared/logger';
import { ffmpeg } from '../src/shared/exec';
import { StoryboardSchema, VideoRequestSchema, type DirectorTimeline } from '../src/shared/storyboard';
import { fontFit, timelineStyle } from '../src/shared/director-styles';
import { makeLayout } from '../src/remotion/director/kit';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { scenes: { type: 'string' }, 'no-checks': { type: 'boolean', default: false }, 'free-voice': { type: 'boolean', default: false } },
});
const id = positionals[0];
if (!id) throw new Error('Uso: npm run qa:frames -- <id> [--scenes s3,s7] [--no-checks] [--free-voice]');
const p = directorPaths(id);
const out = path.join(p.dir, 'qa');
fs.mkdirSync(out, { recursive: true });

// 1 · Línea de tiempo con la voz en caché o con una voz gratuita (nunca de pago)
const request = VideoRequestSchema.parse(readJson(p.request));
const storyboard = StoryboardSchema.parse(readJson(p.storyboard));
const catalog = await voiceCatalog();
const chosen = request.voice ?? null;
const paid = !!catalog.find((v) => v.id === chosen)?.paid;
const lastTimelineFile = path.join(p.dir, 'timeline.json');
const sameNarration = (() => {
  if (!fs.existsSync(lastTimelineFile)) return false;
  const last = JSON.parse(fs.readFileSync(lastTimelineFile, 'utf8')) as { timeline?: DirectorTimeline } & DirectorTimeline;
  const tl = last.timeline ?? last;
  return JSON.stringify(narrationScenes({ ...storyboard, scenes: tl.scenes.map((s) => s.scene) })) === JSON.stringify(narrationScenes(storyboard));
})();
let req = request;
const notes: string[] = [];
if (values['free-voice'] || (paid && !sameNarration)) {
  const free = catalog.filter((v) => v.available && !v.paid && v.provider !== 'chatterbox');
  const pick = free.find((v) => v.id === 'piper:es_MX-claude-high') ?? free.find((v) => v.locale.startsWith(request.language));
  if (!pick) throw new Error('No hay voz gratuita disponible para preparar la vista previa (npm run setup:voice).');
  req = { ...request, voice: pick.id, allowPaid: false };
  notes.push(`Tiempos aproximados con voz gratuita (${pick.name}): la narración cambió desde el último render y la voz final es de pago.`);
} else if (paid) {
  notes.push('Narración idéntica al último render: se usan las frases de pago ya en caché (sin coste).');
}
const log = createLogger(`qa:${id}`, path.join(out, 'qa.log'));
const warnings: string[] = [];
console.log('Preparando línea de tiempo…');
// prepareTimeline escribe el estado del proyecto (línea de tiempo, voz, ajustes, fotos): la revisión no debe
// tocarlo (el editor de la app y el último render dependen de él). Se guarda antes y se restaura después;
// la voz y la línea de tiempo de la revisión quedan en qa/.
const touched = [p.timeline, p.voice, p.voiceSettings, p.assets];
const backup = new Map(touched.map((f) => [f, fs.existsSync(f) ? fs.readFileSync(f) : null]));
let built: Awaited<ReturnType<typeof prepareTimeline>>['built'];
try {
  ({ built } = await prepareTimeline({ id, request: req, storyboard, tier: 'final', progress: () => {}, info: (m) => log.info(m), warn: (m) => warnings.push(m), log }));
  if (fs.existsSync(p.voice)) fs.copyFileSync(p.voice, path.join(out, 'voice.wav'));
} finally {
  for (const [f, data] of backup) {
    if (data) fs.writeFileSync(f, data);
    else fs.rmSync(f, { force: true });
  }
}
const timeline = built.timeline;
fs.writeFileSync(path.join(out, 'timeline.json'), JSON.stringify(timeline));

// 2 · Fotogramas
const only = values.scenes ? new Set(values.scenes.split(',').map((x) => x.trim())) : null;
const serveUrl = await getBundle();
const browser = await openRenderBrowser();
const server = await startFileServer(p.dir);
const style = timelineStyle(timeline);
const W = timeline.width;
const H = timeline.height;
const SCALE = 0.5;
const CHECK_W = 180;
const CHECK_H = Math.round((CHECK_W * H) / W);

async function still(frame: number, file: string, qaLayer: 'backdrop' | 'content' | null, scale: number) {
  const inputProps = { timeline, baseUrl: server.url, qaLayer };
  const composition = await selectComposition({ serveUrl, id: 'DirectorMain', inputProps, puppeteerInstance: browser, logLevel: 'error' });
  await renderStill({ composition, serveUrl, inputProps, frame, output: file, puppeteerInstance: browser, scale, imageFormat: 'png', logLevel: 'error' });
}

async function rgba(file: string): Promise<Buffer> {
  const r = await ffmpeg(['-loglevel', 'error', '-i', file, '-vf', `scale=${CHECK_W}:${CHECK_H}:flags=area`, '-f', 'image2pipe', '-c:v', 'rawvideo', '-pix_fmt', 'rgba', '-'], { binaryStdout: true });
  return r.stdoutBuffer!;
}

/** Color dominante (el fondo liso) de un render del fondo. */
function dominant(buf: Buffer): [number, number, number] {
  const counts = new Map<number, number>();
  for (let i = 0; i < buf.length; i += 4) {
    const key = ((buf[i]! >> 3) << 10) | ((buf[i + 1]! >> 3) << 5) | (buf[i + 2]! >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  return [((best >> 10) & 31) * 8 + 4, ((best >> 5) & 31) * 8 + 4, (best & 31) * 8 + 4];
}

interface Issue { scene: string; at: string; check: 'collision' | 'overflow'; value: number; message: string }
const issues: Issue[] = [];

async function checkFrame(sceneId: string, at: string, frame: number) {
  const fb = path.join(out, `_b-${sceneId}-${at}.png`);
  const fc = path.join(out, `_c-${sceneId}-${at}.png`);
  await still(frame, fb, 'backdrop', 0.25);
  await still(frame, fc, 'content', 0.25);
  const [b, c] = await Promise.all([rgba(fb), rgba(fc)]);
  fs.rmSync(fb, { force: true });
  fs.rmSync(fc, { force: true });
  const bg = dominant(b);
  const ts = timeline.scenes.find((s) => s.scene.id === sceneId)!;
  const own = timelineStyle(timeline, ts.scene.look);
  const layout = makeLayout(timeline.format, W, H, own.layout, fontFit(own));
  // Área segura: hasta la franja de subtítulos si los hay; sin ellos, hasta el final de esa franja (debajo empieza la
  // interfaz de las apps). Las fotos a sangre (photo-focus, collage) ocupan el cuadro a propósito: no cuentan.
  const safeBottom = Math.round(((timeline.subtitles ? layout.captions.y : layout.captions.y + layout.captions.h) / H) * CHECK_H);
  const fullBleed = ts.scene.composition === 'photo-focus' || ts.scene.composition === 'collage';
  let inked = 0;
  let clash = 0;
  let overflow = 0;
  for (let y = 0; y < CHECK_H; y++) {
    for (let x = 0; x < CHECK_W; x++) {
      const i = (y * CHECK_W + x) * 4;
      if (c[i + 3]! < 60) continue;
      inked++;
      const d = Math.hypot(b[i]! - bg[0], b[i + 1]! - bg[1], b[i + 2]! - bg[2]);
      if (d > 90) clash++;
      if (!fullBleed && y > safeBottom) overflow++;
    }
  }
  if (inked === 0) return;
  const clashPct = (100 * clash) / inked;
  if (clashPct > 4) issues.push({ scene: sceneId, at, check: 'collision', value: +clashPct.toFixed(1), message: `${sceneId} (${at}): ${clashPct.toFixed(1)} % del contenido cae sobre formas del fondo` });
  if (overflow > 0.004 * CHECK_W * CHECK_H) issues.push({ scene: sceneId, at, check: 'overflow', value: overflow, message: `${sceneId} (${at}): contenido por debajo del área segura` });
}

const rows: string[] = [];
try {
  for (const ts of timeline.scenes) {
    const sid = ts.scene.id;
    if (only && !only.has(sid)) continue;
    const points: Array<[string, number]> = [
      ['entrada', 0.15],
      ['medio', 0.5],
      ['salida', 0.92],
    ];
    const imgs: string[] = [];
    for (const [label, f] of points) {
      const frame = ts.startFrame + Math.min(ts.durationInFrames - 1, Math.round(ts.durationInFrames * f));
      const file = path.join(out, `${sid}-${label}.png`);
      await still(frame, file, null, SCALE);
      imgs.push(path.basename(file));
      if (!values['no-checks'] && label !== 'entrada') await checkFrame(sid, label, frame);
    }
    const sc = ts.scene;
    const own = issues.filter((x) => x.scene === sid);
    const st = sc.staging ? Object.entries(sc.staging).filter(([k, v]) => !(k === 'backdrop' && v === 'auto') && !(k === 'anchor' && v === 'top') && !(k === 'headline' && v === 'show') && v !== false).map(([k, v]) => `${k}:${v}`).join(' ') : '';
    rows.push(
      `<section class="${own.length ? 'bad' : ''}"><header><b>${sid}</b> · ${sc.composition}${sc.inverted ? ' · negativo' : ''}${st ? ` · ${st}` : ''} · ${(ts.durationInFrames / timeline.fps).toFixed(1)} s` +
        `<p>${esc(sc.purpose ?? '')}</p><p class="n">«${esc(sc.narration)}»</p>${own.map((x) => `<p class="i">⚠ ${esc(x.message)}</p>`).join('')}</header>` +
        `<div>${imgs.map((f, k) => `<figure><img src="${f}"><figcaption>${points[k]![0]}</figcaption></figure>`).join('')}</div></section>`,
    );
    process.stdout.write(`\r${sid} listo${' '.repeat(20)}`);
  }
} finally {
  await server.close();
  await browser.close({ silent: true }).catch(() => {});
}

function esc(t: string) {
  return t.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!);
}

const html = `<!doctype html><meta charset="utf-8"><title>QA · ${esc(storyboard.title)}</title>
<style>body{font:14px system-ui;background:#1b1b1b;color:#eee;margin:24px}section{display:flex;gap:16px;padding:12px 0;border-top:1px solid #333}
section.bad header b{color:#ff7a59}header{width:260px;flex:none}p{margin:6px 0;color:#bbb}p.n{font-style:italic;color:#999}p.i{color:#ff9a7a}
section>div{display:flex;gap:8px}figure{margin:0}img{height:420px;display:block}figcaption{color:#888;padding-top:4px}</style>
<h1>${esc(storyboard.title)}</h1><p>${esc(style.name)} · ${timeline.scenes.length} escenas · ${(timeline.durationInFrames / timeline.fps).toFixed(1)} s</p>
${[...notes, ...warnings].map((n) => `<p>${esc(n)}</p>`).join('')}
${storyboard.treatment ? `<p><b>Idea:</b> ${esc(storyboard.treatment.idea)}<br><b>Concepto:</b> ${esc(storyboard.treatment.concept)}</p>` : ''}
${rows.join('\n')}`;
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'qa.json'), JSON.stringify({ id, at: new Date().toISOString(), notes, warnings, issues }, null, 2));
console.log(`\n\nHoja: ${path.join(out, 'index.html')}`);
for (const n of notes) console.log(`· ${n}`);
console.log(issues.length ? `${issues.length} aviso(s):\n${issues.map((x) => `  ⚠ ${x.message}`).join('\n')}` : 'Sin choques ni desbordes detectados.');
