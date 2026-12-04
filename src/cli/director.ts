/**
 * AI Video Director — CLI
 *
 *   npm run director -- "Explica cómo funciona la fotosíntesis" [--format 9:16] [--duration 30]
 *        [--lang es] [--voice Paulina] [--speed 1] [--intensity medium] [--no-music] [--no-sfx]
 *        [--no-subtitles] [--offline] [--style auto|<estilo>|custom-…] [--music-mode auto|library|synth]
 *        [--blend creator:typography+motion,retro-analog:texture] [--looks explainer-motion]   (mezcla de estilos)
 *        [--sfx-volume -18] [--no-sfx-cues] [--verbatim] [--prompt-file guion.md]
 *        [--expressiveness 0.6] [--voice-intensity 0.5] [--pauses tight|natural|relaxed] [--allow-paid]
 *        [--draft]   (borrador con voz rápida; el render final usa la voz elegida)
 *   npm run director -- --resume <id>     (re-renderiza desde storyboard.json, sin llamar a la IA)
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { runDirectorJob } from '../modules/director/job';
import { createCreativeStack } from '../modules/director/pipeline';
import { DirectionSchema } from '../shared/storyboard';
import { createDirectorProject, DIRECTOR_DRAFT_PREFIX, DIRECTOR_JOB_PREFIX } from '../modules/director/store';
import { acquireWorkerLock, enqueue, releaseWorkerLock } from '../modules/pipeline/queue';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    format: { type: 'string', default: '9:16' },
    duration: { type: 'string', default: '30' },
    lang: { type: 'string', default: 'es' },
    voice: { type: 'string' },
    speed: { type: 'string', default: '1' },
    intensity: { type: 'string', default: 'medium' },
    style: { type: 'string', default: 'auto' },
    blend: { type: 'string' },
    looks: { type: 'string' },
    'no-music': { type: 'boolean', default: false },
    'no-sfx': { type: 'boolean', default: false },
    'no-subtitles': { type: 'boolean', default: false },
    offline: { type: 'boolean', default: false },
    'music-mode': { type: 'string', default: 'auto' },
    'sfx-volume': { type: 'string', default: '-18' },
    'no-sfx-cues': { type: 'boolean', default: false },
    verbatim: { type: 'boolean', default: false },
    'prompt-file': { type: 'string' },
    expressiveness: { type: 'string', default: '0.6' },
    'voice-intensity': { type: 'string', default: '0.5' },
    pauses: { type: 'string', default: 'natural' },
    'allow-paid': { type: 'boolean', default: false },
    draft: { type: 'boolean', default: false },
    resume: { type: 'string' },
  },
});

// --blend estilo:dim+dim,estilo:dim · --looks a,b → dirección combinada sobre el estilo base
const direction =
  values.blend || values.looks
    ? DirectionSchema.parse({
        base: values.style === 'auto' ? 'explainer-motion' : values.style,
        blend: (values.blend ?? '')
          .split(',')
          .filter(Boolean)
          .map((x) => {
            const [style, dims] = x.split(':');
            return { style: style!.trim(), dims: (dims ?? '').split('+').map((d) => d.trim()).filter(Boolean) };
          }),
        looks: (values.looks ?? '').split(',').map((x) => x.trim()).filter(Boolean),
      })
    : null;
const prompt = (values['prompt-file'] ? fs.readFileSync(values['prompt-file'], 'utf8') : positionals.join(' ')).trim();
if (!prompt && !values.resume) {
  console.error('Uso: npm run director -- "tu idea de video" [opciones]   |   --resume <id>');
  process.exit(2);
}

const id = values.resume
  ? values.resume
  : createDirectorProject({
      prompt,
      format: values.format as '9:16',
      durationSec: Number(values.duration),
      language: values.lang as 'es',
      voice: values.voice ?? null,
      voiceSpeed: Number(values.speed),
      intensity: values.intensity as 'medium',
      style: values.style,
      direction,
      music: !values['no-music'],
      musicMode: values['music-mode'] as 'auto',
      sfx: !values['no-sfx'],
      sfxVolumeDb: Number(values['sfx-volume']),
      sfxCues: !values['no-sfx-cues'],
      subtitles: !values['no-subtitles'],
      verbatim: values.verbatim,
      voiceStyle: { expressiveness: Number(values.expressiveness), intensity: Number(values['voice-intensity']), pauses: values.pauses as 'natural' },
      allowPaid: values['allow-paid'],
    }).id;

// Un solo proceso pesado a la vez: si la app ya procesa la cola, se encola allí.
if (!acquireWorkerLock()) {
  enqueue(`${values.draft ? DIRECTOR_DRAFT_PREFIX : DIRECTOR_JOB_PREFIX}${id}`);
  console.log(`Otro proceso (la app) está procesando la cola: proyecto ${id} encolado.`);
  // Si la app arrancó con una versión anterior del código, no procesará la cola hasta reiniciarla
  const health = await fetch(`http://127.0.0.1:${process.env.APP_PORT || 4321}/api/health`).then((r) => r.json() as Promise<{ staleCode?: boolean }>).catch(() => null);
  if (health?.staleCode) console.log('⚠ La app se abrió con una versión anterior del código: reiníciala (Ctrl+C y npm run app) para que procese este trabajo.');
  console.log(`Síguelo en http://127.0.0.1:${process.env.APP_PORT || 4321}/#/director/${id}`);
  process.exit(0);
}

let lastPct = -1;
const t0 = Date.now();
try {
  const r = await runDirectorJob(id, {
    draft: values.draft,
    creative: values.offline ? createCreativeStack('offline') : undefined,
    onProgress: (f, d) => {
      const pct = Math.floor(f * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        process.stdout.write(`\r[${String(pct).padStart(3)}%] ${d.slice(0, 90).padEnd(90)}`);
      }
    },
    onInfo: (m) => process.stdout.write(`\n${m}\n`),
  });
  releaseWorkerLock();
  console.log(`\n\n${r.ok ? '✔' : '✖'} ${r.file}`);
  console.log(`  ${r.durationSec.toFixed(1)} s · ${r.storyboard.scenes.length} escenas · proyecto ${r.id} · ${Math.round((Date.now() - t0) / 1000)} s`);
  console.log(`  Subtítulos: ${r.srt}`);
  if (r.warnings.length) console.log(`  Avisos:\n${r.warnings.map((w) => `   - ${w}`).join('\n')}`);
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  releaseWorkerLock();
  console.error(`\n\n✖ ${(e as Error).message}`);
  process.exit(1);
}
