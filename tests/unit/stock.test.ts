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

describe('Selección inteligente de recursos (fases 1–3)', () => {
  const photo = (id: number, tags: string, extra: Record<string, unknown> = {}) =>
    mapPixabayImage({ id, pageURL: `https://pixabay.com/photos/x-${id}/`, tags, largeImageURL: `https://pixabay.com/get/${id}_1280.jpg`, webformatURL: `https://pixabay.com/get/${id}_640.jpg`, imageWidth: 6000, imageHeight: 4000, user: `autor${id}`, user_id: id, views: 1000, downloads: 500, likes: 40, ...extra });

  it('Pixabay: miniatura de 340 px, etiquetas en orden y popularidad', () => {
    const p = photo(21, 'Cashier, shop, payment');
    expect(p.preview).toBe('https://pixabay.com/get/21_340.jpg');
    expect(p.tags).toEqual(['cashier', 'shop', 'payment']);
    expect(p.popularity).toEqual({ views: 1000, downloads: 500, likes: 40 });
  });

  it('Pixabay: filtros opcionales en la petición y horizontal por defecto', async () => {
    const urls: string[] = [];
    const fake = (async (url: string | URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ hits: [] }));
    }) as typeof fetch;
    const prov = new PixabayProvider('k', fake);
    await prov.searchPhotos('filtros por defecto', { orientation: 'portrait', perPage: 5 });
    await prov.searchPhotos('filtros vertical', { orientation: 'portrait', perPage: 5, photoOrientation: 'vertical', category: 'business', editorsChoice: true, order: 'latest' });
    expect(urls[0]).toContain('orientation=horizontal');
    expect(urls[0]).toContain('min_width=1280');
    expect(urls[1]).toContain('orientation=vertical');
    expect(urls[1]).toContain('min_height=1280');
    expect(urls[1]).toContain('category=business');
    expect(urls[1]).toContain('editors_choice=true');
    expect(urls[1]).toContain('order=latest');
  });

  it('429 con renovación corta: espera y reintenta una vez', async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      return calls === 1 ? new Response('limit', { status: 429, headers: { 'X-RateLimit-Reset': '0.05', 'X-RateLimit-Remaining': '0' } }) : new Response(JSON.stringify({ hits: [] }));
    }) as typeof fetch;
    await new PixabayProvider('k', fake).searchPhotos('reintento 429', { orientation: 'portrait', perPage: 5 });
    expect(calls).toBe(2);
  });

  it('dHash: imágenes iguales a distancia 0, opuestas a 64', async () => {
    const { dHash, hamming } = await import('../../src/modules/stock/visual-signals');
    const ramp = Buffer.from(Array.from({ length: 72 }, (_, i) => (i % 9) * 20));
    const inv = Buffer.from(Array.from({ length: 72 }, (_, i) => 200 - (i % 9) * 20));
    expect(hamming(dHash(ramp), dHash(ramp))).toBe(0);
    expect(hamming(dHash(ramp), dHash(inv))).toBe(64);
  });

  it('la revisión visual manda sobre las etiquetas', async () => {
    const { scoreCandidate } = await import('../../src/modules/stock/ranking');
    const ctx = { maxTag: 4, targetAspect: 1.4, approach: null, minWidth: 900 };
    const tagsOnly = scoreCandidate({ asset: photo(31, 'open, sign, shop'), family: 'base', query: 'shop', tagScore: 4, judge: { relevance: 2, composition: 7, reject: false, note: 'no muestra un cliente' } }, ctx);
    const right = scoreCandidate({ asset: photo(32, 'customer, cashier'), family: 'literal', query: 'customer', tagScore: 2, judge: { relevance: 9, composition: 7, reject: false, note: '' } }, ctx);
    expect(right.score).toBeGreaterThan(tagsOnly.score);
    expect(right.why).toContain('revisión 9/10');
  });

  it('asignación: evita fotos casi iguales y no repite recursos entre escenas', async () => {
    const { assignDiverse, scoreCandidate } = await import('../../src/modules/stock/ranking');
    const ctx = { maxTag: 4, targetAspect: 1.4, approach: null, minWidth: 900 };
    const mk = (id: number, rel: number, hash: string, author?: string) =>
      scoreCandidate({ asset: { ...photo(id, 'customer, shop'), ...(author ? { author } : {}) }, family: 'base', query: 'customer', tagScore: 4, judge: { relevance: rel, composition: 8, reject: false, note: '' }, hash }, ctx);
    const a1 = mk(41, 9, 'ffff0000ffff0000');
    const a2 = mk(42, 9, 'ffff0000ffff0001'); // casi igual a a1
    const b1 = mk(43, 8, '0f0f0f0f0f0f0f0f');
    const picks = assignDiverse([
      { sceneId: 's1', candidates: [a1, b1] },
      { sceneId: 's2', candidates: [a1, a2, b1] },
    ]);
    const ids = [...picks.values()].map((p) => p.pick.asset.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toEqual(expect.arrayContaining(['41', '42']));
  });

  it('descartes de la revisión y puntuaciones bajas dejan la escena sin foto', async () => {
    const { assignDiverse, scoreCandidate } = await import('../../src/modules/stock/ranking');
    const ctx = { maxTag: 4, targetAspect: 1.4, approach: null, minWidth: 900 };
    const logo = scoreCandidate({ asset: photo(51, 'brand, logo'), family: 'base', query: 'brand', tagScore: 4, judge: { relevance: 9, composition: 9, reject: true, note: 'logo visible' } }, ctx);
    const weak = scoreCandidate({ asset: photo(52, 'random'), family: 'base', query: 'brand', tagScore: 1, judge: { relevance: 1, composition: 3, reject: false, note: '' } }, ctx);
    expect(assignDiverse([{ sceneId: 's1', candidates: [logo, weak] }]).size).toBe(0);
  });
});

describe('Fuentes abiertas: Openverse y NASA (fase D)', () => {
  const ov = (over: Record<string, unknown> = {}) => ({
    id: 'abc-123', title: 'Old cash register', foreign_landing_url: 'https://www.flickr.com/photos/x/1', url: 'https://live.staticflickr.com/1_b.jpg',
    creator: 'Ana', creator_url: 'https://flickr.com/x', license: 'by', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/',
    provider: 'flickr', source: 'flickr', filetype: 'jpg', mature: false, width: 1024, height: 683, thumbnail: 'https://api.openverse.org/v1/images/abc-123/thumb/',
    attribution: '"Old cash register" by Ana is licensed under CC BY 2.0.',
    tags: [{ name: 'Shop', accuracy: null }, { name: 'register', accuracy: null }, { name: 'banana', accuracy: 0.4 }],
    ...over,
  });

  it('Openverse: solo CC BY / CC0 / PDM, atribución completa y etiquetas fiables', async () => {
    const { mapOpenverseImage } = await import('../../src/modules/stock/openverse');
    const a = mapOpenverseImage(ov())!;
    expect(a.provider).toBe('openverse');
    expect(a.license).toBe('CC BY 2.0 — https://creativecommons.org/licenses/by/2.0/');
    expect(a.attribution).toContain('CC BY 2.0');
    expect(a.tags).toEqual(['shop', 'register']);
    expect(a.description).toContain('Old cash register');
    expect(mapOpenverseImage(ov({ license: 'by-sa' }))).toBeNull();
    expect(mapOpenverseImage(ov({ license: 'by-nc' }))).toBeNull();
    expect(mapOpenverseImage(ov({ mature: true }))).toBeNull();
    expect(mapOpenverseImage(ov({ filetype: 'gif' }))).toBeNull();
    expect(mapOpenverseImage(ov({ title: 'Vice President Pence Meets with Small Business Owners' }))).toBeNull();
    expect(mapOpenverseImage(ov({ tags: [{ name: 'lingerie', accuracy: null }] }))).toBeNull();
  });

  it('Openverse: búsqueda compacta (exige todos los términos)', async () => {
    const { compactQuery } = await import('../../src/modules/stock/openverse');
    expect(compactQuery('customer shopping bags paying cashier')).toBe('customer shopping bags');
    expect(compactQuery('small business owner talking to customer counter')).toBe('business owner customer');
  });

  it('Openverse: reintenta una vez ante 504 y filtra por resolución', async () => {
    const { OpenverseProvider } = await import('../../src/modules/stock/openverse');
    let calls = 0;
    const f = (async () => {
      calls++;
      if (calls === 1) return new Response('error code: 504', { status: 504 });
      return new Response(JSON.stringify({ results: [ov(), ov({ id: 'small', width: 640 })] }), { status: 200 });
    }) as typeof fetch;
    const r = await new OpenverseProvider(f, 1).searchPhotos(`retry-test-${Date.now()}`, { orientation: 'landscape', perPage: 20 });
    expect(calls).toBe(2);
    expect(r.map((a) => a.id)).toEqual(['abc-123']);
  });

  it('NASA: archivo «large», sin material de terceros y crédito NASA', async () => {
    const { mapNasaItem, NASA_TOPICS } = await import('../../src/modules/stock/nasa');
    const item = (desc: string) => ({
      data: [{ nasa_id: 'iss071e1', title: 'iss071e1', description: desc, keywords: ['Earth', 'City lights'], center: 'JSC', media_type: 'image' }],
      links: [
        { href: 'https://images-assets.nasa.gov/image/iss071e1/iss071e1~thumb.jpg', rel: 'preview', render: 'image', width: 640, height: 426 },
        { href: 'https://images-assets.nasa.gov/image/iss071e1/iss071e1~large.jpg', rel: 'alternate', render: 'image', width: 1920, height: 1280 },
        { href: 'https://images-assets.nasa.gov/image/iss071e1/iss071e1~orig.jpg', rel: 'canonical', render: 'image', width: 8256, height: 5504 },
      ],
    });
    const a = mapNasaItem(item('City lights of Mexico at night seen from the space station.'))!;
    expect(a.files.map((f) => f.width)).toEqual([1920]);
    expect(a.author).toBe('NASA JSC');
    expect(a.preview).toContain('~thumb');
    expect(a.description).toContain('City lights of Mexico');
    expect(mapNasaItem(item('Photo © Getty Images'))).toBeNull();
    expect(NASA_TOPICS.test('city lights from space')).toBe(true);
    expect(NASA_TOPICS.test('cash register small shop')).toBe(false);
  });

  it('crédito: igual que antes para Pixabay; con CC BY añade la licencia y creditos.txt usa la atribución', async () => {
    const { screenCredit } = await import('../../src/modules/director/assets');
    const { creditsText } = await import('../../src/modules/export/export');
    expect(screenCredit({ author: 'Ana', provider: 'pixabay', license: 'Pixabay Content License' })).toBe('Ana / pixabay');
    const c = { provider: 'openverse', assetId: 'abc', kind: 'photo' as const, author: 'Ana', sourceUrl: 'https://flickr.com/1', license: 'CC BY 2.0 — https://creativecommons.org/licenses/by/2.0/', attribution: '"Old cash register" by Ana is licensed under CC BY 2.0.' };
    expect(screenCredit(c)).toBe('Ana · CC BY 2.0 / openverse');
    expect(creditsText('X', [c])).toContain('"Old cash register" by Ana is licensed under CC BY 2.0. Fuente: https://flickr.com/1');
  });

  it('DIRECTOR_STOCK_EXTRA elige las fuentes abiertas', async () => {
    const { extraStockProviders } = await import('../../src/modules/stock/factory');
    expect(extraStockProviders(undefined).map((p) => p.name)).toEqual(['openverse', 'nasa']);
    expect(extraStockProviders('nasa').map((p) => p.name)).toEqual(['nasa']);
    expect(extraStockProviders('none')).toEqual([]);
  });
});

describe('Video de stock en el Director (fase E)', () => {
  it('elige el archivo 1080p (no el 4K) y calcula un tamaño de clip par ≤ 1920', async () => {
    const { videoSource, clipSize } = await import('../../src/modules/director/assets');
    const files = [
      { url: 't', width: 640, height: 360 },
      { url: 'm', width: 1920, height: 1080 },
      { url: 'l', width: 3840, height: 2160 },
    ];
    expect(videoSource(files)?.url).toBe('m');
    expect(videoSource([{ url: 's', width: 1280, height: 720 }])?.url).toBe('s');
    expect(clipSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(clipSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
    expect(clipSize(1281, 721)).toEqual({ width: 1282, height: 722 });
  });

  it('visual.media es opcional (null = foto) y el control de calidad avisa si no hay hueco de imagen', async () => {
    const { SceneSchema } = await import('../../src/shared/storyboard');
    const { checkQuality } = await import('../../src/shared/quality');
    const base = { id: 's1', durationSec: 4, narration: 'Servimos café.', onScreenText: 'Café', camera: 'none', transition: 'cut', sfx: 'none' };
    const visual = { emphasis: null, items: [], series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: 'barista pouring coffee' };
    expect(SceneSchema.parse({ ...base, composition: 'photo-focus', visual }).visual.media).toBeNull();
    const bad = SceneSchema.parse({ ...base, composition: 'kinetic-title', visual: { ...visual, media: 'video' } });
    const ok = SceneSchema.parse({ ...base, id: 's2', composition: 'photo-focus', visual: { ...visual, media: 'video' } });
    const issues = checkQuality({ scenes: [bad, ok] } as never, { format: '9:16', language: 'es' }).issues.filter((i) => i.check === 'media');
    expect(issues.map((i) => i.sceneId)).toEqual(['s1']);
  });
});
