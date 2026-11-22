import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeSilences } from '../../src/modules/analysis/silence';
import { openDb, setDbForTests, getDb } from '../../src/modules/database/db';
import { ingest, sortTakes } from '../../src/modules/ingestion/ingest';
import { checkIntegrity, probeMedia } from '../../src/modules/ingestion/probe';
import { enqueue, recoverStaleJobs } from '../../src/modules/pipeline/queue';
import { createStageContext } from '../../src/shared/events';
import { projectPaths, ROOT } from '../../src/shared/paths';
import { makeSample } from '../../scripts/make-sample';
import { analyzeFaces } from '../../src/modules/analysis/faces';

const FIX = path.join(ROOT, 'tests', 'fixtures', 'generated');
let sample: Awaited<ReturnType<typeof makeSample>>;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-int-'));

beforeAll(async () => {
  sample = fs.existsSync(path.join(FIX, 'muestra-01.mp4')) && fs.existsSync(path.join(FIX, 'sin-audio.mp4'))
    ? { mp4: path.join(FIX, 'muestra-01.mp4'), mov: path.join(FIX, 'muestra-02.mov'), mute: path.join(FIX, 'sin-audio.mp4'), script: path.join(FIX, 'muestra-01.md'), seconds: 0, usedPexels: false }
    : await makeSample(FIX);
  setDbForTests(openDb(path.join(tmp, 'db.sqlite')));
});
afterAll(() => {
  setDbForTests(null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('ingesta', () => {
  it('lee metadatos de MP4 (resolución, FPS, audio)', async () => {
    const info = await probeMedia(sample.mp4);
    expect(info.video?.displayWidth).toBe(1080);
    expect(info.video?.displayHeight).toBe(1920);
    expect(Math.round(info.video!.fps)).toBe(30);
    expect(info.audio?.sampleRate).toBe(48000);
    expect((await checkIntegrity(info)).ok).toBe(true);
  });
  it('lee MOV', async () => {
    const info = await probeMedia(sample.mov);
    expect(info.container).toContain('mov');
    expect(info.video).not.toBeNull();
  });
  it('acepta archivos sin audio con advertencia', async () => {
    const info = await probeMedia(sample.mute);
    expect(info.audio).toBeNull();
    const r = await checkIntegrity(info);
    expect(r.ok).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/no tiene audio/);
  });
  it('detecta archivos truncados (copia incompleta)', async () => {
    const broken = path.join(tmp, 'roto.mp4');
    const buf = fs.readFileSync(sample.mov);
    fs.writeFileSync(broken, buf.subarray(0, Math.floor(buf.length * 0.4)));
    const ok = await probeMedia(broken).then((i) => checkIntegrity(i)).then((r) => r.ok).catch(() => false);
    expect(ok).toBe(false);
  });
  it('ordena tomas por nombre de forma natural', () => {
    expect(sortTakes(['/a/toma-10.mp4', '/a/toma-2.mp4', '/a/toma-1.mov'])).toEqual(['/a/toma-1.mov', '/a/toma-2.mp4', '/a/toma-10.mp4']);
  });
  it('une varias tomas (MOV + MP4 sin audio) en una copia de trabajo CFR sin tocar los originales', async () => {
    const p = projectPaths(path.join(tmp, 'proj'));
    const before = fs.statSync(sample.mov).mtimeMs;
    const r = await ingest([sample.mute, sample.mov], p, createStageContext('t', 'import'), { fps: 30 });
    expect(r.mezzanine.width).toBe(1080);
    const expected = r.infos.reduce((a, i) => a + i.video!.durationSec, 0);
    expect(Math.abs(r.mezzanine.durationSec - expected)).toBeLessThan(0.07);
    expect(fs.existsSync(p.analysisWav)).toBe(true);
    expect(fs.existsSync(p.proxy)).toBe(true);
    expect(fs.statSync(sample.mov).mtimeMs).toBe(before);
    const mezz = await probeMedia(p.mezzanine);
    expect(mezz.video!.fps).toBe(30);
    // El orden natural pone muestra-02.mov antes que sin-audio.mp4: el silencio queda al final
    const sil = analyzeSilences(p.analysisWav, -30).analysis;
    const movDur = r.infos[0]!.video!.durationSec;
    expect(sil.silences.some((s) => s.start <= movDur + 0.3 && s.end >= expected - 0.5)).toBe(true);
  });
  it('detector de rostros responde (o se degrada con aviso)', async () => {
    const p = projectPaths(path.join(tmp, 'proj'));
    const f = await analyzeFaces(p.proxy);
    expect(f.framing.x).toBeGreaterThan(0);
    expect(f.samples.length === 0 || f.samples.length > 5).toBe(true);
  });
});

describe('cola persistente', () => {
  it('no duplica trabajos activos del mismo proyecto', () => {
    const a = enqueue('proyecto-a');
    const b = enqueue('proyecto-a');
    expect(a.id).toBe(b.id);
  });
  it('recupera trabajos interrumpidos (proceso muerto)', () => {
    const j = enqueue('proyecto-b');
    getDb().prepare("UPDATE jobs SET status = 'running', worker_pid = 999999 WHERE id = ?").run(j.id);
    expect(recoverStaleJobs()).toBeGreaterThanOrEqual(1);
    const row = getDb().prepare('SELECT status FROM jobs WHERE id = ?').get(j.id) as { status: string };
    expect(row.status).toBe('queued');
  });
});
