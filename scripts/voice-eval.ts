/**
 * Evaluación de voces con audio REAL en español de México (no con parámetros).
 *
 *   node --import tsx scripts/voice-eval.ts --voices piper:es_MX-claude-high,elevenlabs:<id> [--preset mx-conversational] [--allow-paid] [--model eleven_v4]
 *
 * Para cada voz sintetiza un guion conversacional mexicano con el mismo motor que usa el video, guarda el WAV,
 * lo transcribe con whisper (palabras perdidas o mal articuladas por frase) y mide la prosodia (variación de
 * tono, ritmo, caídas finales). Escribe un informe en exports/voice-eval/<fecha>/ para escucharlo y compararlo.
 * Las voces de pago solo se generan con --allow-paid (muestra el coste estimado antes).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from '../src/shared/paths';
import { presetById, VOICE_PRESETS } from '../src/shared/voice-direction';
import { writeWav } from '../src/modules/audio/wav';
import { estimateCost, joinScenes, narrateScenes, voiceCatalog } from '../src/modules/director/narration/engine';
import { prosodyReport } from '../src/modules/director/narration/metrics';
import { comparePronunciation, transcribe } from '../src/modules/director/narration/verify';

const SCRIPT = [
  { id: 's1', narration: '¿Neta nunca te ha pasado? Le escribes a un negocio a las nueve de la noche y nadie te contesta.' },
  { id: 's2', narration: 'Al día siguiente ya compraste en otro lado. Así, sin más.' },
  { id: 's3', narration: 'Pues así se te van los clientes todos los días, y ni cuenta te das.' },
  { id: 's4', narration: 'La buena noticia es que tiene solución, y es mucho más sencilla de lo que crees.' },
];

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const catalog = await voiceCatalog();
  const ids = (arg('voices') ?? catalog.filter((v) => v.available && !v.paid && v.locale.startsWith('es') && v.provider === 'piper').map((v) => v.id).join(',')).split(',').filter(Boolean);
  const preset = presetById(arg('preset') ?? 'mx-conversational') ?? VOICE_PRESETS[0]!;
  const allowPaid = process.argv.includes('--allow-paid');
  const model = arg('model');
  const style = { preset: preset.preset, expressiveness: preset.expressiveness, intensity: preset.intensity, pauses: preset.pauses, ...(model ? { model } : {}) };
  const outDir = path.join(PATHS.root, 'exports', 'voice-eval', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
  fs.mkdirSync(outDir, { recursive: true });
  const fullText = SCRIPT.map((s) => s.narration).join(' ');
  const rows: Array<Record<string, unknown>> = [];

  for (const id of ids) {
    const entry = catalog.find((v) => v.id === id);
    if (!entry) {
      console.log(`✗ ${id}: voz desconocida`);
      continue;
    }
    if (!entry.available) {
      console.log(`✗ ${entry.name}: no disponible — ${entry.reason}`);
      rows.push({ voice: id, name: entry.name, error: entry.reason });
      continue;
    }
    if (entry.paid) {
      const cost = estimateCost(id, fullText, undefined, style);
      if (!allowPaid) {
        console.log(`✗ ${entry.name}: de pago (≈US$${(cost ?? 0).toFixed(4)}); añade --allow-paid para generarla`);
        continue;
      }
      console.log(`$ ${entry.name}: coste estimado ≈US$${(cost ?? 0).toFixed(4)} (${fullText.length} caracteres)`);
    }
    const t0 = Date.now();
    try {
      const narr = await narrateScenes(SCRIPT, { voice: id, speed: preset.speed, style, language: 'es', onInfo: (m) => console.log(`  ${m}`) });
      const ms = Date.now() - t0;
      const file = path.join(outDir, `${id.replace(/[^\w-]+/g, '_')}.wav`);
      const all = joinScenes(narr);
      writeWav(file, { sampleRate: 48000, channels: [all] });
      // Inteligibilidad por frase (whisper sin pista)
      const segs = narr.flatMap((n) => n.segments);
      let words = 0;
      let missing: string[] = [];
      for (const n of narr) {
        const check = comparePronunciation(n.segments.map((s) => s.text).join(' '), await transcribe(n.samples, 'es'));
        words += n.segments.map((s) => s.text).join(' ').split(/\s+/).length;
        missing = missing.concat(check.missing);
      }
      const pros = prosodyReport(narr.map((n) => ({ samples: n.samples, words: n.segments.map((s) => s.text).join(' ').split(/\s+/).length })), 48000);
      const row = { voice: id, name: entry.name, file: path.relative(PATHS.root, file), seconds: Math.round((all.length / 48000) * 10) / 10, generatedSec: Math.round(ms / 100) / 10, sentences: segs.length, missingWords: missing, missingRate: Math.round((missing.length / words) * 1000) / 10, pitchVariationSt: pros.withinStd, betweenSentencesSt: pros.betweenStd, endingVariety: pros.endingVariety, wordsPerSec: pros.wordsPerSec, liveliness: pros.liveliness };
      rows.push(row);
      console.log(`✓ ${entry.name}: ${row.seconds}s en ${row.generatedSec}s · palabras perdidas ${row.missingRate}% ${missing.length ? `(${missing.join(', ')})` : ''} · variación de tono ${pros.withinStd} st · ${pros.wordsPerSec} pal/s · viveza ${pros.liveliness}/100`);
    } catch (e) {
      console.log(`✗ ${entry.name}: ${(e as Error).message}`);
      rows.push({ voice: id, name: entry.name, error: (e as Error).message });
    }
  }
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ preset: preset.preset, script: SCRIPT, results: rows }, null, 2));
  console.log(`\nInforme y audios: ${path.relative(PATHS.root, outDir)}/ (escúchalos: las métricas no sustituyen al oído)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
