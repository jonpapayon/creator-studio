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

import { mapPixabayImage, mapPixabayVideo, PixabayProvider, pixabaySlug } from '../../src/modules/stock/pixabay';

describe('Pixabay: mapeo, calidad y caché', () => {
  const vfile = (w: number, h: number, size = 5e6) => ({ url: `https://cdn.pixabay.com/v/${w}x${h}.mp4`, width: w, height: h, size, thumbnail: '' });
  const vhit = (id: number, tags: string, files: Record<string, ReturnType<typeof vfile>>, duration = 15) => ({
    id, pageURL: `https://pixabay.com/videos/${tags.split(',')[0]!.trim().replace(/ /g, '-')}-${id}/`, tags, duration, videos: files, user: 'autora', user_id: 7,
  });
  const concept = lookupConcept('pescador')!;
  const opts = { minDuration: 2, blocklist: ['luxury'], usedBefore: 0, output: { width: 1080, height: 1920 } };

  it('usa las etiquetas como descripción verificable y acredita al autor', () => {
    const a = mapPixabayVideo(vhit(1, 'fisherman, fishing, lake', { medium: vfile(1920, 1080), small: vfile(1280, 720) }));
    expect(a.description).toContain('fisherman');
    expect(a.authorUrl).toBe('https://pixabay.com/users/autora-7/');
    expect(pixabaySlug('https://pixabay.com/videos/man-fishing-lake-12345/')).toBe('man fishing lake');
  });
  it('4K horizontal → pantalla completa recortando a 9:16 sin ampliar', () => {
    const a = mapPixabayVideo(vhit(2, 'fishing, river', { large: vfile(3840, 2160, 40e6), medium: vfile(1920, 1080) }));
    const ev = evaluateAsset(a, concept, opts);
    expect(ev.layout).toBe('full');
    expect(ev.file!.width).toBe(3840);
  });
  it('1080p horizontal → tarjeta (nunca se amplía a pantalla completa)', () => {
    const a = mapPixabayVideo(vhit(3, 'fishing, boat', { large: { url: '', width: 0, height: 0, size: 0, thumbnail: '' }, medium: vfile(1920, 1080) }));
    const ev = evaluateAsset(a, concept, opts);
    expect(ev.accepted).toBe(true);
    expect(ev.layout).toBe('card');
  });
  it('vertical 1080x1920 → pantalla completa preferente', () => {
    const a = mapPixabayVideo(vhit(4, 'fisherman', { medium: vfile(1080, 1920) }));
    expect(evaluateAsset(a, concept, opts).layout).toBe('full');
  });
  it('descarta archivos demasiado pesados y baja resolución', () => {
    const a = mapPixabayVideo(vhit(5, 'fishing', { large: vfile(3840, 2160, 300e6), tiny: vfile(960, 540) }));
    expect(evaluateAsset(a, concept, opts).accepted).toBe(false);
  });
  it('fotos de 1280 px solo como tarjeta', () => {
    const p = mapPixabayImage({ id: 9, pageURL: 'https://pixabay.com/photos/fisherman-net-9/', tags: 'fisherman, net, sea', largeImageURL: 'https://pixabay.com/get/x_1280.jpg', imageWidth: 6000, imageHeight: 4000, user: 'foto', user_id: 3 });
    expect(p.files[0]!.width).toBe(1280);
    const ev = evaluateAsset(p, concept, opts);
    expect(ev.layout).toBe('card');
  });
  it('cachea 24 h sin guardar la API key y respeta el límite 429', async () => {
    let calls = 0;
    const fake = (async (url: string | URL) => {
      calls++;
      expect(String(url)).toContain('key=secreta');
      return new Response(JSON.stringify({ hits: [vhit(11, 'fisherman', { medium: vfile(1080, 1920) })] }));
    }) as typeof fetch;
    const prov = new PixabayProvider('secreta', fake);
    await prov.searchVideos('fisherman test cache', { orientation: 'portrait', perPage: 5 });
    const r = await prov.searchVideos('fisherman test cache', { orientation: 'portrait', perPage: 5 });
    expect(calls).toBe(1);
    expect(r[0]!.id).toBe('11');
    const { getDb } = await import('../../src/modules/database/db');
    const keys = (getDb().prepare('SELECT key FROM search_cache').all() as Array<{ key: string }>).map((x) => x.key).join(' ');
    expect(keys).not.toContain('secreta');
    const limited = new PixabayProvider('k', (async () => new Response('API rate limit exceeded', { status: 429 })) as typeof fetch);
    await expect(limited.searchVideos('otra consulta', { orientation: 'portrait', perPage: 5 })).rejects.toThrow(/Límite/);
  });
  it('sin PIXABAY_API_KEY el motor continúa y lo registra', async () => {
    const plan = await planStock({ candidates: [{ momentIndex: 0, concept, word: { text: 'pescador', start: 1, end: 1.4, confidence: 1, suspect: false }, available: 3, score: 3 }], provider: new PixabayProvider(null), maxConcepts: 2, minDuration: 2, blocklist: [], output: { width: 1080, height: 1920 }, preferVideo: true, ctx: createStageContext('t', 'stock') });
    expect(plan.limitations[0]).toMatch(/PIXABAY_API_KEY/);
  });
});

describe('exclusiones semánticas', () => {
  it('"manzanas" no acepta flores de manzano', () => {
    const c = lookupConcept('manzanas')!;
    const a = mapPixabayVideo({ id: 50, pageURL: 'https://pixabay.com/videos/id-50/', tags: 'apple blossom, bloom, apple tree, spring', duration: 15, videos: { large: { url: 'u', width: 3840, height: 2160, size: 4e7, thumbnail: '' } }, user: 'x', user_id: 1 });
    expect(evaluateAsset(a, c, { minDuration: 2, blocklist: [], usedBefore: 0, output: { width: 1080, height: 1920 } }).accepted).toBe(false);
  });
});
