import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeSample } from '../../scripts/make-sample';
import { writeWav } from '../../src/modules/audio/wav';
import { runPipeline } from '../../src/modules/pipeline/pipeline';
import { createProject, loadProject } from '../../src/modules/projects/store';
import { verifyOutput } from '../../src/modules/export/verify';
import { ENV } from '../../src/shared/env';
import { ROOT, projectPaths, PATHS } from '../../src/shared/paths';
import { EdlSchema } from '../../src/shared/schemas';

/**
 * Escenario de aceptación: grabación → transcripción → conceptos → stock → subtítulos →
 * cortes y zooms → B-roll → identidad → audio → render → MP4 vertical → descripción → créditos.
 * La pista musical es una señal de prueba (acordes senoidales) marcada testOnly: solo sirve
 * para comprobar el ducking; jamás se elige en producción.
 */
function testMusicLibrary(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-music-'));
  const fs48 = 48000;
  const n = fs48 * 20;
  const L = new Float32Array(n);
  const freqs = [220, 277.18, 329.63];
  for (let i = 0; i < n; i++) {
    const t = i / fs48;
    let v = 0;
    for (const f of freqs) v += Math.sin(2 * Math.PI * f * t) / freqs.length;
    L[i] = 0.25 * v * (0.7 + 0.3 * Math.sin(2 * Math.PI * 0.25 * t));
  }
  writeWav(path.join(dir, 'tono-prueba.wav'), { sampleRate: fs48, channels: [L, Float32Array.from(L)] });
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify([{ id: 'tono-prueba', file: 'tono-prueba.wav', title: 'Señal de prueba', artist: 'Creator Studio (tests)', license: 'Señal sintética de prueba, uso interno', testOnly: true }]));
  return dir;
}

describe('pipeline completo', () => {
  it('convierte una grabación en un MP4 vertical publicable y verificado', async () => {
    const sample = await makeSample(path.join(ROOT, 'tests', 'fixtures', 'generated'));
    const profile = (process.env.E2E_PROFILE as 'preview' | 'standard' | 'high') ?? 'standard';
    const project = createProject({ name: 'e2e origen del dinero', files: [sample.mp4], scriptPath: sample.script, settings: { output: { profile } } });
    const musicDir = testMusicLibrary();
    try {
      await runPipeline(project.id, { deps: { allowTestMusic: true, musicDir } });
      const p = loadProject(project.id);
      const pp = projectPaths(path.join(PATHS.projects, project.id));
      expect(p.status).toBe('done');
      expect(p.result).not.toBeNull();

      const edl = EdlSchema.parse(JSON.parse(fs.readFileSync(pp.edl, 'utf8')));
      // Cortes: pausas y toma repetida eliminadas
      expect(edl.output.durationSec).toBeLessThan(sample.seconds - 3);
      expect(edl.video.removed.some((r) => r.reason === 'silence')).toBe(true);
      // Cada decisión visual tiene una razón editorial
      for (const d of [...edl.camera, ...edl.broll, ...edl.graphics]) expect(d.reason.length).toBeGreaterThan(5);
      expect(edl.camera.length).toBeGreaterThan(0);
      expect(edl.subtitles.cues.length).toBeGreaterThan(5);
      for (const c of edl.subtitles.cues) expect(c.lines.length).toBeLessThanOrEqual(2);
      if (ENV.stockProvider === 'pexels' ? ENV.pexelsApiKey : ENV.pixabayApiKey) {
        expect(edl.broll.length).toBeGreaterThan(0);
        expect(edl.credits.some((c) => c.provider === ENV.stockProvider)).toBe(true);
      }
      expect(edl.audio.music?.trackId).toBe('tono-prueba');

      // Verificación independiente del MP4 final
      const scale = profile === 'preview' ? 0.5 : 1;
      const report = await verifyOutput(p.result!.file, { width: 1080 * scale, height: 1920 * scale, fps: 30, durationSec: edl.output.durationSec, requireAudio: true });
      expect(report.checks.filter((c) => !c.ok)).toEqual([]);

      // Entregables
      const dir = p.result!.exportDir;
      expect(fs.readFileSync(path.join(dir, `${project.id}.srt`), 'utf8')).toMatch(/^1\n00:00:0/);
      expect(fs.readFileSync(path.join(dir, 'descripcion.txt'), 'utf8')).toMatch(/#/);
      expect(fs.existsSync(path.join(dir, 'creditos.txt'))).toBe(true);
      const audio = JSON.parse(fs.readFileSync(path.join(pp.audio, 'audio-report.json'), 'utf8'));
      expect(audio.mix.musicUsed).toBe(true);
      expect(audio.mix.finalPeakDb).toBeLessThanOrEqual(-1.4);
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true });
    }
  });
});
