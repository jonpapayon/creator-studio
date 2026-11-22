import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, setDbForTests } from '../../src/modules/database/db';
import { lookupConcept } from '../../src/modules/editorial/lexicon';
import { mapPexelsPhoto, mapPexelsVideo, PexelsProvider, slugDescription } from '../../src/modules/stock/pexels';
import { evaluateAsset } from '../../src/modules/stock/relevance';
import { planStock } from '../../src/modules/stock/engine';
import type { BRollCandidate } from '../../src/modules/editorial/analyze';
import { createStageContext } from '../../src/shared/events';

const video = (id: number, slug: string, w = 1080, h = 1920, duration = 12) => ({
  id,
  width: w,
  height: h,
  url: `https://www.pexels.com/video/${slug}-${id}/`,
  duration,
  user: { name: 'Autor Uno', url: 'https://www.pexels.com/@autor' },
  video_files: [
    { quality: 'hd', file_type: 'video/mp4', width: Math.round(w / 2), height: Math.round(h / 2), link: `https://videos.example/${id}-sd.mp4` },
    { quality: 'hd', file_type: 'video/mp4', width: w, height: h, link: `https://videos.example/${id}-hd.mp4` },
  ],
});

beforeAll(() => setDbForTests(openDb(path.join(os.tmpdir(), `cs-stock-${process.pid}-${Date.now()}.sqlite`))));
afterAll(() => setDbForTests(null));

describe('Pexels: mapeo y pertinencia', () => {
  it('extrae la descripción del slug de la URL', () => {
    expect(slugDescription('https://www.pexels.com/video/a-man-fishing-on-a-lake-855564/')).toBe('a man fishing on a lake');
    expect(slugDescription('https://www.pexels.com/video/855564/')).toBe('');
  });
  const concept = lookupConcept('pescador')!;
  const opts = { minDuration: 2, blocklist: ['luxury', 'yacht'], usedBefore: 0, output: { width: 1080, height: 1920 } };
  it('acepta un recurso que muestra el concepto y elige el archivo adecuado', () => {
    const ev = evaluateAsset(mapPexelsVideo(video(1, 'man-fishing-at-sunrise')), concept, opts);
    expect(ev.accepted).toBe(true);
    expect(ev.layout).toBe('full');
    expect(ev.file!.width).toBe(1080);
  });
  it('rechaza recursos sin relación semántica', () => {
    expect(evaluateAsset(mapPexelsVideo(video(2, 'woman-drinking-coffee')), concept, opts).accepted).toBe(false);
  });
  it('rechaza estética aspiracional bloqueada por la marca', () => {
    expect(evaluateAsset(mapPexelsVideo(video(3, 'fishing-from-a-luxury-yacht')), concept, opts).accepted).toBe(false);
  });
  it('rechaza baja resolución', () => {
    expect(evaluateAsset(mapPexelsVideo(video(4, 'fisherman-boat', 540, 960)), concept, opts).accepted).toBe(false);
  });
  it('usa fotos horizontales de alta resolución solo como tarjeta', () => {
    const photo = mapPexelsPhoto({ id: 9, width: 6000, height: 4000, url: 'https://www.pexels.com/photo/fisherman-with-net-9/', alt: 'Fisherman with a net', photographer: 'Foto Grafa', photographer_url: 'https://x', src: { original: 'https://img/9.jpg', large2x: 'https://img/9-l.jpg' } });
    const ev = evaluateAsset(photo, concept, opts);
    expect(ev.accepted).toBe(true);
    expect(ev.layout).toBe('card');
  });
});

describe('motor de stock', () => {
  it('continúa sin API key y registra la limitación', async () => {
    const provider = new PexelsProvider(null);
    const c = lookupConcept('manzanas')!;
    const cand: BRollCandidate = { momentIndex: 0, concept: c, word: { text: 'manzanas', start: 1, end: 1.4, confidence: 1, suspect: false }, available: 3, score: 3 };
    const plan = await planStock({ candidates: [cand], provider, maxConcepts: 3, minDuration: 2, blocklist: [], output: { width: 1080, height: 1920 }, preferVideo: true, ctx: createStageContext('t', 'stock') });
    expect(plan.online).toBe(false);
    expect(plan.limitations[0]).toMatch(/PEXELS_API_KEY/);
    expect(plan.entries[0]!.asset).toBeNull();
  });
  it('no repite el mismo recurso dentro de un video', async () => {
    const fake = (async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/videos/search')) return new Response(JSON.stringify({ videos: [video(10, 'apples-and-fish-market')] }));
      if (u.includes('/v1/search')) return new Response(JSON.stringify({ photos: [] }));
      return new Response('x');
    }) as typeof fetch;
    const provider = new PexelsProvider('test-key', fake);
    const a = lookupConcept('manzanas')!;
    const b = lookupConcept('pescado')!;
    const w = (t: string, s: number) => ({ text: t, start: s, end: s + 0.3, confidence: 1, suspect: false });
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(new Uint8Array([0, 0, 0]))) as typeof fetch;
    try {
      const plan = await planStock({
        candidates: [
          { momentIndex: 0, concept: a, word: w('manzanas', 1), available: 3, score: 3 },
          { momentIndex: 1, concept: b, word: w('pescado', 5), available: 3, score: 3 },
        ],
        provider, maxConcepts: 3, minDuration: 2, blocklist: [], output: { width: 1080, height: 1920 }, preferVideo: true, ctx: createStageContext('t', 'stock'),
        cacheDir: path.join(os.tmpdir(), `cs-stock-cache-${process.pid}`),
      });
      expect(plan.entries[0]!.asset?.assetId).toBe('10');
      expect(plan.entries[1]!.asset).toBeNull();
      expect(plan.entries[1]!.rejected.some((r) => r.reason.includes('ya usado'))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
