import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, setDbForTests } from '../../src/modules/database/db';
import { applySceneData, DataError, entityName, fetchOwid, fetchWorldBank, normalizeUnit, parseCsv, resolveSceneData } from '../../src/modules/data';
import { SceneSchema, type Scene } from '../../src/shared/storyboard';

beforeAll(() => setDbForTests(openDb(path.join(os.tmpdir(), `cs-data-${process.pid}-${Date.now()}.sqlite`))));
afterAll(() => setDbForTests(null));

const OWID_CSV = 'entity,code,year,life_expectancy_0\nMexico,MEX,1990,70.1\nMexico,MEX,2020,72.5\nWorld,OWID_WRL,2020,71.9\n"Korea, South",KOR,2020,83.5\n';
const OWID_META = JSON.stringify({ chart: { title: 'Life expectancy', citation: 'UN WPP (2024) – with major processing by Our World in Data', originalChartUrl: 'https://ourworldindata.org/grapher/life-expectancy' }, columns: { x: { titleShort: 'Life expectancy', unit: 'years' } } });

function fakeFetch(routes: Record<string, string>, calls: string[] = []): typeof fetch {
  return (async (url: string | URL) => {
    const u = String(url);
    calls.push(u);
    const key = Object.keys(routes).find((k) => u.includes(k));
    return key ? new Response(routes[key], { status: 200 }) : new Response('not found', { status: 404 });
  }) as typeof fetch;
}

const scene = (over: Omit<Partial<Scene>, 'visual'> & { visual?: Partial<Scene['visual']> }): Scene =>
  SceneSchema.parse({
    id: 's1',
    durationSec: 4,
    narration: 'México vive más.',
    onScreenText: 'Vivimos más',
    composition: 'line-chart',
    camera: 'none',
    transition: 'cut',
    sfx: 'none',
    ...over,
    visual: { emphasis: null, items: [], series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, ...over.visual },
  });

describe('datos abiertos', () => {
  it('lee CSV con comillas y nombra países en el idioma del video', () => {
    expect(parseCsv(OWID_CSV)[4]).toEqual(['Korea, South', 'KOR', '2020', '83.5']);
    expect(entityName('MEX', 'Mexico', 'es')).toBe('México');
    expect(entityName('OWID_WRL', 'World', 'es')).toBe('Mundo');
  });

  it('normaliza unidades (años, % del título del Banco Mundial)', () => {
    expect(normalizeUnit('years', '', 'es')).toBe('años');
    expect(normalizeUnit('', 'Individuals using the Internet (% of population)', 'es')).toBe('%');
    expect(normalizeUnit(null, 'GDP per capita (current US$)', 'es')).toBeNull();
  });

  it('OWID: series por entidad, rango de años y cita sin la coletilla de procesado', async () => {
    const d = await fetchOwid({ provider: 'owid', indicator: 'life-expectancy', entities: ['MEX', 'OWID_WRL'], from: 2000, to: null }, 'es', fakeFetch({ '.csv': OWID_CSV, '.metadata.json': OWID_META }));
    expect(d.series.map((s) => [s.name, s.points])).toEqual([
      ['México', [{ x: 2020, y: 72.5 }]],
      ['Mundo', [{ x: 2020, y: 71.9 }]],
    ]);
    expect(d.unit).toBe('años');
    expect(d.source).toBe('Our World in Data · UN WPP (2024)');
    expect(d.license).toBe('CC BY 4.0');
  });

  it('Banco Mundial: ordena por año, ignora nulos y explica los errores', async () => {
    const rows = [
      { indicator: { id: 'X', value: 'Thing (% of total)' }, country: { id: 'MX', value: 'Mexico' }, countryiso3code: 'MEX', date: '2021', value: 50 },
      { indicator: { id: 'X', value: 'Thing (% of total)' }, country: { id: 'MX', value: 'Mexico' }, countryiso3code: 'MEX', date: '2020', value: 40 },
      { indicator: { id: 'X', value: 'Thing (% of total)' }, country: { id: 'MX', value: 'Mexico' }, countryiso3code: 'MEX', date: '2022', value: null },
    ];
    const f = fakeFetch({ '/country/': JSON.stringify([{ page: 1 }, rows]), '/indicator/X.TEST?format': JSON.stringify([{}, [{ name: 'Thing (% of total)', unit: '', source: { value: 'WDI' } }]]) });
    const d = await fetchWorldBank({ provider: 'worldbank', indicator: 'X.TEST', entities: ['MEX'], from: null, to: null }, 'es', f);
    expect(d.series[0]!.points).toEqual([
      { x: 2020, y: 40 },
      { x: 2021, y: 50 },
    ]);
    expect(d.unit).toBe('%');
    expect(d.source).toBe('Banco Mundial (WDI)');
    await expect(fetchWorldBank({ provider: 'worldbank', indicator: 'BAD.CODE', entities: ['MEX'], from: null, to: null }, 'es', fakeFetch({ '/country/': JSON.stringify([{ message: [{ value: 'Invalid indicator' }] }]), '/indicator/BAD.CODE?format': '[]' }))).rejects.toThrow(DataError);
  });

  it('guarda data.json y no vuelve a descargar si la referencia no cambia; sin datos, line-chart falla', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-data-'));
    const calls: string[] = [];
    const f = fakeFetch({ '.csv': OWID_CSV, '.metadata.json': OWID_META }, calls);
    const s = scene({ visual: { data: { provider: 'owid', indicator: 'life-expectancy-2', entities: ['MEX'], from: null, to: null } } });
    const a = await resolveSceneData({ projectDir: dir, scenes: [s], lang: 'es', warn: () => {}, fetchImpl: f });
    expect(a.get('s1')!.series[0]!.points).toHaveLength(2);
    const n = calls.length;
    await resolveSceneData({ projectDir: dir, scenes: [s], lang: 'es', warn: () => {}, fetchImpl: f });
    expect(calls.length).toBe(n);
    const empty = scene({ id: 's2', visual: { data: { provider: 'owid', indicator: 'life-expectancy-2', entities: ['ZZZ'], from: null, to: null } } });
    await expect(resolveSceneData({ projectDir: dir, scenes: [empty], lang: 'es', warn: () => {}, fetchImpl: f })).rejects.toThrow(/no tiene valores/);
  });

  it('bar-chart con datos toma el último valor de cada serie con su fuente', () => {
    const s = scene({ composition: 'bar-chart', visual: { items: ['aa', 'bb'], series: [1, 2], data: { provider: 'owid', indicator: 'xx', entities: ['MEX', 'USA'], from: null, to: null } } });
    const out = applySceneData(s, {
      provider: 'owid', indicator: 'x', title: 'X', unit: null, source: 'Our World in Data', sourceUrl: '', license: 'CC BY 4.0', retrievedAt: '',
      series: [
        { code: 'MEX', name: 'México', points: [{ x: 2000, y: 1 }, { x: 2020, y: 72.46 }] },
        { code: 'USA', name: 'Estados Unidos', points: [{ x: 2020, y: 1234.6 }] },
      ],
    });
    expect(out.visual.items).toEqual(['México', 'Estados Unidos']);
    expect(out.visual.series).toEqual([72.5, 1235]);
    expect(out.visual.source).toBe('Our World in Data · 2020');
  });

  it('line-chart y map exigen visual.data', () => {
    expect(() => scene({ composition: 'map' })).toThrow(/requiere visual.data/);
  });
});
