import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb, openDb, setDbForTests } from '../../src/modules/database/db';
import { startWatcher } from '../../src/modules/pipeline/watcher';
import { PATHS, ROOT } from '../../src/shared/paths';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-watch-'));
const inbox = path.join(tmp, 'pendientes');
const created: string[] = [];

beforeAll(() => {
  setDbForTests(openDb(path.join(tmp, 'db.sqlite')));
  fs.mkdirSync(inbox, { recursive: true });
});
afterAll(() => {
  setDbForTests(null);
  // Limpieza de proyectos y archivos creados por la prueba
  for (const id of created) fs.rmSync(path.join(PATHS.projects, id), { recursive: true, force: true });
  for (const f of fs.readdirSync(PATHS.processing)) if (f.startsWith('watch-test')) fs.rmSync(path.join(PATHS.processing, f), { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('modo watch', () => {
  it('espera a que termine la copia antes de encolar', async () => {
    const src = path.join(ROOT, 'tests', 'fixtures', 'generated', 'muestra-02.mov');
    const dest = path.join(inbox, 'watch-test-video.mov');
    const data = fs.readFileSync(src);
    // Simula una copia lenta: primero la mitad del archivo
    fs.writeFileSync(dest, data.subarray(0, Math.floor(data.length / 2)));
    const w = startWatcher({ inbox, pollMs: 100000, stableChecks: 2 });
    w.tick();
    fs.appendFileSync(dest, data.subarray(Math.floor(data.length / 2)));
    w.tick(); // tamaño cambió → reinicia el contador
    w.tick();
    expect((getDb().prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n).toBe(0);
    // Forzar mtime antiguo para simular copia terminada hace rato
    const old = new Date(Date.now() - 10_000);
    fs.utimesSync(dest, old, old);
    w.tick();
    w.tick();
    w.tick();
    w.stop();
    const jobs = getDb().prepare('SELECT * FROM jobs').all() as Array<{ project_id: string }>;
    expect(jobs).toHaveLength(1);
    created.push(jobs[0]!.project_id);
    expect(fs.existsSync(dest)).toBe(false); // movido a procesando/
    const pj = JSON.parse(fs.readFileSync(path.join(PATHS.projects, jobs[0]!.project_id, 'project.json'), 'utf8'));
    expect(pj.sources[0].originalPath).toContain('procesando');
    expect(fs.statSync(pj.sources[0].originalPath).size).toBe(data.length); // original intacto
  });
});
