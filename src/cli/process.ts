#!/usr/bin/env node
/**
 * Procesa un video (o varias tomas) de principio a fin.
 *
 *   npm run process -- --input ./videos/pendientes/video-01.mp4
 *   npm run process -- --input toma1.mov --input toma2.mov --name "Mi video" --script guion.md
 *   npm run process -- --input ./carpeta-con-tomas
 *   npm run process -- --project 2026-11-22-mi-video --from editorial     (reprocesar)
 *
 * Opciones: --profile preview|standard|high  --style editorial|boxed|minimal  --no-music  --no-broll
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { bus } from '../shared/events';
import { STAGES, type StageName } from '../shared/schemas';
import { discoverInputs } from '../modules/ingestion/ingest';
import { createProject, loadProject } from '../modules/projects/store';
import { enqueue, getJob, startWorker } from '../modules/pipeline/queue';

const STAGE_ES: Record<StageName, string> = {
  import: 'Importación', analysis: 'Análisis', transcription: 'Transcripción', stock: 'Búsqueda de recursos',
  editorial: 'Plan editorial', composition: 'Composición', render: 'Renderizado', export: 'Exportación',
};

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', multiple: true, short: 'i' },
      name: { type: 'string' },
      script: { type: 'string' },
      project: { type: 'string' },
      from: { type: 'string' },
      profile: { type: 'string' },
      style: { type: 'string' },
      'no-music': { type: 'boolean' },
      'no-broll': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || (!values.input?.length && !values.project)) {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
    process.exit(values.help ? 0 : 1);
  }
  if (values.from && !STAGES.includes(values.from as StageName)) throw new Error(`Etapa desconocida: ${values.from}. Opciones: ${STAGES.join(', ')}`);

  let projectId = values.project;
  if (!projectId) {
    let files: string[] = [];
    let script = values.script ?? null;
    for (const inp of values.input ?? []) {
      const abs = path.resolve(inp);
      if (!fs.existsSync(abs)) throw new Error(`No existe: ${inp}`);
      if (fs.statSync(abs).isDirectory()) {
        const d = discoverInputs(abs);
        files.push(...d.videos);
        script ??= d.script;
      } else files.push(abs);
    }
    if (!script && files.length === 1) {
      const base = files[0]!.replace(/\.[^.]+$/, '');
      script = ['.md', '.txt'].map((e) => base + e).find((f) => fs.existsSync(f)) ?? null;
    }
    files = [...new Set(files)];
    const settings: Record<string, unknown> = {};
    if (values.profile) settings.output = { profile: values.profile };
    if (values.style) settings.subtitles = { style: values.style };
    if (values['no-music']) settings.audio = { music: false };
    if (values['no-broll']) settings.broll = { enabled: false };
    const name = values.name ?? path.basename(files[0] ?? 'video').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    const project = createProject({ name, files, scriptPath: script, settings });
    projectId = project.id;
    console.log(`Proyecto creado: ${projectId}${script ? ` (guion: ${path.basename(script)})` : ''}`);
  } else {
    loadProject(projectId);
  }

  bus.onEvent((e) => {
    if (!('projectId' in e) || e.projectId !== projectId) return;
    if (e.type === 'stage-start') console.log(`\n▶ ${STAGE_ES[e.stage]}`);
    if (e.type === 'progress') process.stdout.write(`\r  ${(e.progress * 100).toFixed(0).padStart(3)}%  ${e.detail.slice(0, 90).padEnd(90)}`);
    if (e.type === 'log') console.log(`\n  ${e.level === 'warn' ? '⚠' : '·'} ${e.message}`);
    if (e.type === 'stage-done' && !e.skipped) console.log(`\n✔ ${STAGE_ES[e.stage]}`);
    if (e.type === 'stage-done' && e.skipped) console.log(`↷ ${STAGE_ES[e.stage]} (ya completada)`);
    if (e.type === 'stage-error') console.log(`\n✖ ${STAGE_ES[e.stage]}: ${e.error}`);
  });

  const job = enqueue(projectId, values.from as StageName | undefined);
  const worker = startWorker({ continuous: false });
  if (worker.active) {
    await worker.drain();
    await worker.stop();
  } else {
    console.log('Otro proceso (watch o interfaz) está procesando la cola; el trabajo quedó encolado y se procesará en orden.');
    while (['queued', 'running'].includes(getJob(job.id)?.status ?? '')) await new Promise((r) => setTimeout(r, 3000));
  }
  const p = loadProject(projectId);
  if (p.status === 'done' && p.result) {
    console.log(`\n\n✅ Video terminado: ${p.result.file}`);
    console.log(`   ${p.result.width}x${p.result.height} · ${p.result.fps} fps · ${p.result.durationSec.toFixed(1)} s · ${(p.result.sizeBytes / 1048576).toFixed(1)} MB`);
    console.log(`   Entregables: ${p.result.exportDir}`);
  } else {
    console.error(`\n\n❌ El proceso falló: ${p.error ?? getJob(job.id)?.error ?? 'desconocido'}`);
    console.error(`   Logs: projects/${projectId}/logs/pipeline.jsonl · Reintentar: npm run process -- --project ${projectId}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(`Error: ${(e as Error).message}`);
  process.exit(1);
});
