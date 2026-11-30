/**
 * Instala Piper (TTS neuronal local, gratis) para el AI Video Director:
 *   - entorno Python aislado en vendor/piper/venv con piper-tts
 *   - voces de español de México en models/piper (licencias Apache-2.0 y Unlicense)
 *
 *   npm run setup:voice
 */
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../src/shared/exec';
import { PIPER_BIN, PIPER_MODELS } from '../src/modules/director/voice';

const VOICES = [
  { id: 'es_MX-claude-high', path: 'es/es_MX/claude/high' },
  { id: 'es_MX-ald-medium', path: 'es/es_MX/ald/medium' },
];
const BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

const venv = path.dirname(path.dirname(PIPER_BIN));
if (!fs.existsSync(PIPER_BIN)) {
  console.log('Creando entorno Python en vendor/piper/venv…');
  await run('python3', ['-m', 'venv', venv]);
  await run(path.join(venv, 'bin', 'pip'), ['install', '-q', '--upgrade', 'pip']);
  console.log('Instalando piper-tts…');
  await run(path.join(venv, 'bin', 'pip'), ['install', '-q', 'piper-tts']);
}
fs.mkdirSync(PIPER_MODELS, { recursive: true });
for (const v of VOICES) {
  for (const ext of ['.onnx', '.onnx.json']) {
    const file = path.join(PIPER_MODELS, `${v.id}${ext}`);
    if (fs.existsSync(file)) continue;
    console.log(`Descargando ${v.id}${ext}…`);
    const res = await fetch(`${BASE}/${v.path}/${v.id}${ext}`);
    if (!res.ok) throw new Error(`No se pudo descargar ${v.id}${ext}: HTTP ${res.status}`);
    fs.writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
    fs.renameSync(`${file}.part`, file);
  }
}
console.log('Piper listo. Voz por defecto del Director: es_MX-claude-high.');
