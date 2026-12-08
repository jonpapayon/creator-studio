/**
 * Abre Remotion Studio con la línea de tiempo real de un proyecto del Director, para recorrerlo fotograma a
 * fotograma (composición DirectorMain, escenas como Sequence con nombre «sN · componente»).
 *
 *   npm run qa:studio -- <id> [--port 3123]
 *
 * Usa projects/director/<id>/qa/timeline.json (lo escribe qa:frames, refleja el storyboard actual) o, si no
 * existe, el timeline.json del último render. Sirve la carpeta del proyecto para las fotos y la voz.
 * Ctrl+C cierra Studio y el servidor de archivos. Cierra Studio antes de un render largo (≈1 GB de memoria).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { startFileServer } from '../src/modules/rendering/file-server';
import { directorPaths } from '../src/modules/director/store';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '3123' } } });
const id = positionals[0];
if (!id) throw new Error('Uso: npm run qa:studio -- <id> [--port 3123]');
const p = directorPaths(id);
const qaTimeline = path.join(p.dir, 'qa', 'timeline.json');
const source = fs.existsSync(qaTimeline) ? qaTimeline : path.join(p.dir, 'timeline.json');
if (!fs.existsSync(source)) throw new Error(`No hay línea de tiempo para ${id}: ejecuta antes npm run qa:frames -- ${id}`);
if (source !== qaTimeline) console.log('Aviso: usando el timeline del último render (puede no reflejar cambios recientes del storyboard).');

const server = await startFileServer(p.dir);
const timeline = JSON.parse(fs.readFileSync(source, 'utf8'));
// La voz que corresponde a la línea de tiempo elegida (la de la revisión o la del último render)
const voiceRel = source === qaTimeline ? 'qa/voice.wav' : 'audio/voice.wav';
const props = { timeline, baseUrl: server.url, audioSrc: fs.existsSync(path.join(p.dir, voiceRel)) ? `${server.url}${voiceRel}` : null };
const propsFile = path.join(p.dir, 'qa', 'studio-props.json');
fs.mkdirSync(path.dirname(propsFile), { recursive: true });
fs.writeFileSync(propsFile, JSON.stringify(props));

console.log(`Studio: http://localhost:${values.port}/DirectorMain  (archivos en ${server.url})`);
const child = spawn('npx', ['remotion', 'studio', 'src/remotion/index.ts', `--props=${propsFile}`, `--port=${values.port}`], { stdio: 'inherit' });
const stop = async () => {
  child.kill('SIGINT');
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
