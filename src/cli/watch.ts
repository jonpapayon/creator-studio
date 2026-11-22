#!/usr/bin/env node
/**
 * Modo carpeta: observa videos/pendientes y procesa automáticamente lo que llegue.
 *   npm run process:watch
 * Ctrl+C detiene el proceso de forma segura; los trabajos pendientes se reanudan al volver a iniciar.
 */
import { bus } from '../shared/events';
import { PATHS } from '../shared/paths';
import { startWorker } from '../modules/pipeline/queue';
import { moveInboxItemToDone, startWatcher } from '../modules/pipeline/watcher';

const worker = startWorker({ onJobDone: moveInboxItemToDone });
const watcher = startWatcher();
console.log(`👀 Observando ${PATHS.inbox}`);
console.log(worker.active ? '   Procesamiento secuencial activo.' : '   Otro proceso procesa la cola; aquí solo se detectan archivos.');

bus.onEvent((e) => {
  if (e.type === 'stage-start') console.log(`[${e.projectId}] ▶ ${e.stage}`);
  if (e.type === 'stage-error') console.log(`[${e.projectId}] ✖ ${e.stage}: ${e.error}`);
  if (e.type === 'project-done') console.log(`[${e.projectId}] ✅ ${e.file}`);
  if (e.type === 'log' && e.level === 'warn') console.log(`[${e.projectId}] ⚠ ${e.message}`);
});

let stopping = false;
const shutdown = async () => {
  if (stopping) process.exit(1);
  stopping = true;
  console.log('\nDeteniendo… (el trabajo en curso se reanudará en el próximo inicio)');
  watcher.stop();
  void worker.stop();
  setTimeout(() => process.exit(0), 500);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
