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

/* Opcional: Chatterbox Multilingual (expresivo, lento en CPU). `npm run setup:voice -- --chatterbox` */
if (process.argv.includes('--chatterbox')) {
  const cvenv = path.join(path.dirname(PIPER_BIN), '..', '..', '..', 'chatterbox', 'venv');
  const pip = path.join(cvenv, 'bin', 'pip');
  if (!fs.existsSync(pip)) await run('python3', ['-m', 'venv', cvenv]);
  console.log('Instalando Chatterbox (varios GB; puede tardar)…');
  // En Mac Intel la última PyTorch disponible es 2.2.2: se usan las versiones compatibles
  const intelMac = process.platform === 'darwin' && process.arch === 'x64';
  const torch = intelMac ? ['torch==2.2.2', 'torchaudio==2.2.2'] : ['torch==2.6.0', 'torchaudio==2.6.0'];
  await run(pip, ['install', '-q', ...torch, 'numpy<2', 'setuptools<81']);
  await run(pip, ['install', '-q', '--no-deps', 'chatterbox-tts==0.1.4']);
  await run(pip, ['install', '-q', '--only-binary=:all:', 'llvmlite==0.43.0', 'numba==0.60.0']);
  await run(pip, ['install', '-q', 'librosa==0.11.0', 's3tokenizer', 'transformers==4.46.3', 'tokenizers<0.21', 'diffusers==0.29.0', 'resemble-perth>=1.0.0', 'conformer==0.3.2', 'safetensors==0.5.3', 'pyloudnorm', 'omegaconf', 'numpy<2', 'numba==0.60.0', 'llvmlite==0.43.0']);
  console.log('Chatterbox listo (el modelo, ~3 GB, se descarga en la primera generación). Voz de referencia: assets/voices/aldo-es-mx.wav');
}
