import { describe, expect, it } from 'vitest';
import { countWords, wordBudget } from '../../src/modules/director/creative/budget';
import { OfflineCreative } from '../../src/modules/director/creative/offline';
import { toStoryboard } from '../../src/modules/director/creative/storyboard';
import { synthSfx } from '../../src/modules/director/sfx';
import { proportionalWords, retimeToText, whisperOverruns } from '../../src/modules/director/subtitles';
import { buildTimeline } from '../../src/modules/director/timeline';
import { trimSilence } from '../../src/modules/director/voice';
import { directorPaths, shortTitle } from '../../src/modules/director/store';
import { planSegments } from '../../src/modules/director/segments';
import { chunkWords } from '../../src/remotion/director/components/Captions';
import { cueFrames, makeLayout } from '../../src/remotion/director/kit';
import { SceneSchema, StoryboardSchema, VideoRequestSchema, type Scene } from '../../src/shared/storyboard';

const req = VideoRequestSchema.parse({ prompt: 'Explica por qué el cielo es azul. La luz se dispersa. Al atardecer recorre más aire.' });

const scene = (over: Omit<Partial<Scene>, 'visual'> & { visual?: Partial<Scene['visual']> } = {}): Scene => ({
  id: 's1',
  durationSec: 3,
  minDurationSec: null,
  narration: 'El cielo es azul porque el aire dispersa la luz.',
  onScreenText: 'El aire dispersa el azul',
  composition: 'kinetic-title',
  camera: 'push-in',
  transition: 'cut',
  sfx: 'none',
  inverted: false,
  layers: [],
  cueShift: 0,
  voiceTake: 0,
  voiceSegments: [],
  look: null,
  purpose: null,
  staging: null,
  ...over,
  visual: { emphasis: 'azul', items: [], series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, data: null, media: null, ...over.visual },
});

describe('VideoRequest', () => {
  it('aplica valores por defecto: 9:16, 30 s, dirección automática, español', () => {
    expect(req).toMatchObject({ format: '9:16', durationSec: 30, style: 'auto', direction: null, language: 'es', music: true, subtitles: true });
  });
  it('acepta cualquier duración entera de 10 a 120 s y rechaza el resto', () => {
    expect(VideoRequestSchema.safeParse({ prompt: 'una idea suficiente', durationSec: 63 }).success).toBe(true);
    expect(VideoRequestSchema.safeParse({ prompt: 'una idea suficiente', durationSec: 5 }).success).toBe(false);
    expect(VideoRequestSchema.safeParse({ prompt: 'una idea suficiente', durationSec: 200 }).success).toBe(false);
    expect(VideoRequestSchema.safeParse({ prompt: 'una idea suficiente', durationSec: 62.5 }).success).toBe(false);
  });
  it('presupuesto de palabras proporcional a la duración', () => {
    const b30 = wordBudget(req);
    expect(b30).toBeGreaterThan(55);
    expect(b30).toBeLessThan(75);
    expect(wordBudget({ ...req, durationSec: 60 })).toBeGreaterThan(b30 * 1.8);
  });
});

describe('Validación del storyboard (Zod)', () => {
  it('acepta una escena correcta', () => {
    expect(SceneSchema.safeParse(scene()).success).toBe(true);
  });
  it('exige fuente verificable en cifras', () => {
    const r = SceneSchema.safeParse(scene({ composition: 'counter', visual: { value: 71 } }));
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('fuente');
    expect(SceneSchema.safeParse(scene({ composition: 'counter', visual: { value: 71, source: 'NASA, 2023' } })).success).toBe(true);
  });
  it('limita el texto en pantalla a 9 palabras', () => {
    expect(SceneSchema.safeParse(scene({ onScreenText: 'uno dos tres cuatro cinco seis siete ocho nueve diez', visual: { emphasis: null } })).success).toBe(false);
  });
  it('emphasis debe estar en el texto', () => {
    expect(SceneSchema.safeParse(scene({ visual: { emphasis: 'rojo' } })).success).toBe(false);
  });
  it('process necesita de 2 a 4 pasos', () => {
    expect(SceneSchema.safeParse(scene({ composition: 'process', visual: { items: ['solo uno'] } })).success).toBe(false);
    expect(SceneSchema.safeParse(scene({ composition: 'process', visual: { items: ['Luz', 'Aire', 'Azul'] } })).success).toBe(true);
  });
  it('evita tres composiciones iguales seguidas', () => {
    const scenes = [1, 2, 3].map((i) => scene({ id: `s${i}` }));
    const r = StoryboardSchema.safeParse({ version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style: 'explainer-motion', scenes });
    expect(r.success).toBe(false);
  });
  it('toStoryboard numera escenas y fuerza corte en la primera', () => {
    const sb = toStoryboard(req, { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab', hook: 'abc', title: 'T' }, [
      { narration: 'Hola mundo azul.', onScreenText: 'Mundo azul', composition: 'kinetic-title', emphasis: ' ', items: [], series: [], inverted: false, layers: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, data: null, media: null, camera: 'push-in', transition: 'wipe', sfx: 'none' },
    ]) as { scenes: Scene[] };
    expect(sb.scenes[0]).toMatchObject({ id: 's1', transition: 'cut', visual: { emphasis: null } });
  });
});

describe('Generador local (offline)', () => {
  it('produce un storyboard válido sin IA', async () => {
    const o = new OfflineCreative();
    const brief = await o.brief(req);
    const script = await o.script(req, brief);
    const sb = await o.storyboard(req, brief, script);
    expect(StoryboardSchema.safeParse(sb).success).toBe(true);
    expect(sb.scenes.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Sincronización', () => {
  it('retimeToText conserva el texto exacto de la narración con los tiempos oídos', () => {
    const heard = [
      { text: 'La', start: 0, end: 0.2 },
      { text: 'abejas', start: 0.2, end: 0.7 },
      { text: 'vuelan.', start: 0.7, end: 1.2 },
    ];
    const w = retimeToText('Las abejas vuelan.', heard)!;
    expect(w.map((x) => x.text)).toEqual(['Las', 'abejas', 'vuelan.']);
    expect(w[0]!.start).toBe(0);
    expect(w[2]!.end).toBeCloseTo(1.2, 1);
    for (let i = 1; i < w.length; i++) expect(w[i]!.start).toBeGreaterThanOrEqual(w[i - 1]!.start);
  });
  it('whisperOverruns descarta tiempos que pasan del final del clip', () => {
    const seg = (to: number, tokTo: number) => ({ result: { language: 'es' }, transcription: [{ offsets: { from: 0, to }, text: ' No mañana.', tokens: [{ text: '[_BEG_]', offsets: { from: 0, to: 0 }, p: 1 }, { text: ' No', offsets: { from: 140, to: tokTo }, p: 0.9 }] }] });
    expect(whisperOverruns(seg(30000, 1430), 3.88)).toBe(true);
    expect(whisperOverruns(seg(3800, 5000), 3.88)).toBe(true);
    expect(whisperOverruns(seg(3880, 3700), 3.88)).toBe(false);
  });
  it('retimeToText devuelve null si lo oído no se parece', () => {
    expect(retimeToText('Una frase bastante larga de narración', [{ text: 'no', start: 0, end: 1 }])).toBeNull();
  });
  it('reparto proporcional cubre el intervalo en orden', () => {
    const w = proportionalWords('Hola, mundo azul', 1, 3);
    expect(w).toHaveLength(3);
    expect(w[0]!.start).toBe(1);
    expect(w[2]!.end).toBeLessThanOrEqual(3);
  });
  it('los subtítulos se agrupan en bloques cortos y cortan en puntuación', () => {
    const words = proportionalWords('El sol no es azul. Entonces, ¿de dónde sale el azul del cielo?', 0, 5);
    const chunks = chunkWords(words);
    expect(chunks[0]!.words.map((w) => w.text).join(' ')).toBe('El sol no es azul.');
    for (const c of chunks) expect(c.words.length).toBeLessThanOrEqual(5);
  });
  it('cueFrames hace aparecer cada paso cuando la voz lo nombra', () => {
    const words = proportionalWords('Primero la luz del sol choca con moléculas de aire y el azul se desvía', 0, 4);
    const f = cueFrames(['Luz del sol', 'Moléculas', 'Azul desviado'], words, 30, 120);
    const at = (t: string) => Math.round(words.find((w) => w.text.startsWith(t))!.start * 30) - 4;
    expect(f[0]).toBe(Math.max(0, at('luz')));
    expect(f[1]).toBe(at('moléculas'));
    expect(f[2]!).toBeGreaterThan(f[1]!);
  });
});

describe('Línea de tiempo y layout', () => {
  it('coloca escenas contiguas en la rejilla de frames con solapamiento de transición', () => {
    const sb = StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'explainer-motion',
      scenes: [scene({ id: 's1' }), scene({ id: 's2', composition: 'checklist', transition: 'slide-up', visual: { items: ['a', 'b'] } }), scene({ id: 's3', transition: 'cut' })],
    });
    const audio = sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(48000 * 2), durationSec: 2, words: proportionalWords(s.narration, 0, 2) }));
    const { timeline, voiceStarts } = buildTimeline({ request: req, storyboard: sb, audio, images: new Map() });
    const [a, b, c] = timeline.scenes;
    expect(b!.startFrame).toBe(a!.startFrame + a!.durationInFrames);
    expect(c!.startFrame).toBe(b!.startFrame + b!.durationInFrames);
    expect(a!.overlapOut).toBeGreaterThan(0); // s2 entra con slide-up
    expect(b!.overlapOut).toBe(0); // s3 entra por corte
    expect(timeline.durationInFrames).toBe(c!.startFrame + c!.durationInFrames);
    expect(voiceStarts[0]).toBeCloseTo(0.25);
    expect(timeline.words[0]!.start).toBeCloseTo(0.25, 2);
  });
  it('la banda de subtítulos no se solapa con el área de contenido en ningún formato', () => {
    for (const [f, w, h] of [['9:16', 1080, 1920], ['1:1', 1080, 1080], ['16:9', 1920, 1080]] as const) {
      const l = makeLayout(f, w, h);
      expect(l.content.y + l.content.h).toBeLessThanOrEqual(l.captions.y);
      expect(l.captions.y + l.captions.h).toBeLessThanOrEqual(h);
    }
  });
});

describe('Audio', () => {
  it('SFX cortos y sin saturar', () => {
    for (const t of ['whoosh', 'pop', 'tick'] as const) {
      const x = synthSfx(t, 48000);
      expect(x.length).toBeLessThan(48000 * 0.5);
      expect(Math.max(...Array.from(x, Math.abs))).toBeLessThan(1);
    }
  });
  it('trimSilence recorta silencios en los extremos', () => {
    const x = new Float32Array(48000);
    for (let i = 20000; i < 28000; i++) x[i] = Math.sin(i / 10) * 0.5;
    const y = trimSilence(x, 48000);
    expect(y.length).toBeLessThan(8000 + 2 * 0.04 * 48000 + 2 * 480 + 1);
    expect(y.length).toBeGreaterThan(8000);
  });
  it('countWords', () => expect(countWords('  dos   palabras ')).toBe(2));
});

describe('Proyectos del Director', () => {
  it('título provisional cortado en palabra completa', () => {
    const t = shortTitle('Cómo funciona el interés compuesto y por qué empezar a ahorrar joven cambia el resultado.');
    expect(t.length).toBeLessThanOrEqual(65);
    expect(t.endsWith('…')).toBe(true);
    expect(t).not.toMatch(/\s…$/);
    expect(shortTitle('Idea corta.')).toBe('Idea corta');
  });
  it('rechaza ids con rutas (sin salir de projects/director)', () => {
    expect(() => directorPaths('../etc')).toThrow();
    expect(directorPaths('2026-11-28-ok-ab12').dir).toContain('director');
  });
});

describe('Render incremental por segmentos', () => {
  const sb5 = () =>
    StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'explainer-motion',
      scenes: [
        scene({ id: 's1', onScreenText: 'Uno', visual: { emphasis: null } }),
        scene({ id: 's2', composition: 'checklist', transition: 'slide-up', onScreenText: 'Dos', visual: { emphasis: null, items: ['a', 'b'] } }),
        scene({ id: 's3', transition: 'wipe', onScreenText: 'Tres', visual: { emphasis: null } }),
        scene({ id: 's4', composition: 'checklist', transition: 'cut', onScreenText: 'Cuatro', visual: { emphasis: null, items: ['c', 'd'] } }),
        scene({ id: 's5', transition: 'fade', onScreenText: 'Cinco', visual: { emphasis: null } }),
      ],
    });
  const timelineOf = (sb: ReturnType<typeof sb5>, secs: Record<string, number> = {}) => {
    const audio = sb.scenes.map((s) => {
      const d = secs[s.id] ?? 2;
      return { sceneId: s.id, samples: new Float32Array(Math.round(48000 * d)), durationSec: d, words: proportionalWords(s.narration, 0, d) };
    });
    return buildTimeline({ request: req, storyboard: sb, audio, images: new Map() }).timeline;
  };
  const keys = (sb: ReturnType<typeof sb5>, secs?: Record<string, number>) => planSegments(timelineOf(sb, secs), 'bundle-1', 'standard').map((s) => s.key);

  it('los segmentos cubren todo el video sin huecos', () => {
    const t = timelineOf(sb5());
    const segs = planSegments(t, 'bundle-1', 'standard');
    expect(segs[0]!.from).toBe(0);
    for (let i = 1; i < segs.length; i++) expect(segs[i]!.from).toBe(segs[i - 1]!.to + 1);
    expect(segs.at(-1)!.to).toBe(t.durationInFrames - 1);
  });
  it('sin cambios, todas las claves se mantienen (todo se reutiliza)', () => {
    expect(keys(sb5())).toEqual(keys(sb5()));
  });
  it('editar el texto de una escena invalida esa escena y la siguiente si entra con transición', () => {
    const a = keys(sb5());
    const sb = sb5();
    sb.scenes[1]!.onScreenText = 'Dos editado';
    const b = keys(sb);
    expect(a.map((k, i) => k !== b[i])).toEqual([false, true, true, false, false]); // s3 entra con barrido y muestra la salida de s2
  });
  it('si la siguiente entra por corte, solo cambia la escena editada', () => {
    const a = keys(sb5());
    const sb = sb5();
    sb.scenes[2]!.onScreenText = 'Tres editado'; // s4 entra por corte
    const b = keys(sb);
    expect(a.map((k, i) => k !== b[i])).toEqual([false, false, true, false, false]);
  });
  it('alargar una escena desplaza las siguientes sin volver a renderizarlas', () => {
    const a = keys(sb5());
    const b = keys(sb5(), { s2: 3.5 });
    // cambia s2 (más larga, nuevas palabras); s3 incluye la salida de s2 (su duración afecta a la cámara); s4 y s5 se reutilizan
    expect(a[0]).toBe(b[0]);
    expect(a[1]).not.toBe(b[1]);
    expect(a[3]).toBe(b[3]);
    expect(a[4]).toBe(b[4]);
  });
  it('un cambio en el código de composición invalida todo', () => {
    const t = timelineOf(sb5());
    const k1 = planSegments(t, 'bundle-1', 'standard').map((s) => s.key);
    const k2 = planSegments(t, 'bundle-2', 'standard').map((s) => s.key);
    expect(k1.every((k, i) => k !== k2[i])).toBe(true);
  });
});

describe('Sistemas de estilo', () => {
  it('cada estilo es coherente: transiciones, composiciones y fuentes disponibles', async () => {
    const fs = await import('node:fs');
    const { COMPOSITIONS, BUILTIN_STYLE_IDS } = await import('../../src/shared/storyboard');
    const { DIRECTOR_FONT_FILES, STYLES } = await import('../../src/shared/director-styles');
    expect(Object.keys(STYLES).sort()).toEqual([...BUILTIN_STYLE_IDS].sort());
    for (const s of Object.values(STYLES)) {
      expect(s.transitions.length).toBeGreaterThan(0);
      expect([...s.preferred].sort()).toEqual([...COMPOSITIONS].sort());
      expect(s.guide.length).toBeGreaterThan(200);
      for (const fam of [s.fonts.display, s.fonts.text, s.fonts.label, s.fonts.numeric, ...(s.fonts.swap ? [s.fonts.swap] : [])]) {
        const first = fam.split(',')[0]!.replace(/'/g, '').trim();
        expect(DIRECTOR_FONT_FILES.some((f) => f.family === first)).toBe(true);
      }
    }
    for (const f of DIRECTOR_FONT_FILES) expect(fs.existsSync(`public/${f.file}`)).toBe(true);
  });
  it('normaliza transiciones no admitidas por el estilo (y la primera escena entra por corte)', async () => {
    const { resolveTransition, STYLES } = await import('../../src/shared/director-styles');
    expect(resolveTransition(STYLES.documentary!, 'slide-up')).toBe('fade');
    expect(resolveTransition(STYLES['editorial-brutalist']!, 'fade')).toBe('cut');
    const sb = StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'editorial-brutalist',
      scenes: [scene({ id: 's1' }), scene({ id: 's2', composition: 'checklist', transition: 'fade', visual: { items: ['a', 'b'] } }), scene({ id: 's3', transition: 'wipe' })],
    });
    const audio = sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(48000 * 2), durationSec: 2, words: proportionalWords(s.narration, 0, 2) }));
    const { timeline } = buildTimeline({ request: { ...req, style: 'editorial-brutalist' }, storyboard: sb, audio, images: new Map() });
    expect(timeline.scenes.map((t) => t.scene.transition)).toEqual(['cut', 'cut', 'wipe']);
    expect(timeline.scenes[0]!.overlapOut).toBe(0);
    expect(timeline.scenes[1]!.overlapOut).toBe(STYLES['editorial-brutalist']!.transitionFrames);
  });
  it('el generador offline produce storyboards válidos con transiciones del estilo', async () => {
    const { STYLES } = await import('../../src/shared/director-styles');
    const o = new OfflineCreative();
    for (const style of Object.keys(STYLES) as Array<keyof typeof STYLES>) {
      const r = { ...req, style };
      const brief = await o.brief(r);
      const sb = await o.storyboard(r, brief, await o.script(r, brief));
      expect(sb.style).toBe(style);
      for (const s of sb.scenes.slice(1)) expect(STYLES[style]!.transitions).toContain(s.transition);
    }
  });
});

describe('Pertinencia de fotos', () => {
  it('exige un término discriminante, no solo el tema común', async () => {
    const { rankRelevant } = await import('../../src/modules/director/assets');
    const d = (description: string) => ({ description });
    const res = [d('coffee beans roasted macro'), d('coffee cup beans table'), d('coffee beans sack aroma'), d('coffee beans espresso wallpaper'), d('coffee plantation drying patio sun')];
    const r = rankRelevant(res, ['coffee', 'beans', 'drying', 'patio']);
    expect(r.map((c) => c.a.description)).toEqual(['coffee plantation drying patio sun']);
    expect(rankRelevant(res.slice(0, 4), ['coffee', 'beans', 'drying', 'patio'])).toEqual([]);
    expect(rankRelevant([d('red basket of coffee cherries'), d('coffee cup'), d('coffee shop'), d('coffee tree')], ['coffee', 'red', 'cherries'])[0]!.a.description).toBe('red basket of coffee cherries');
  });
});

describe('Fase 5 — componentes nuevos', () => {
  it('valida los parámetros de cada componente', () => {
    const ok = (o: Parameters<typeof scene>[0]) => SceneSchema.safeParse(scene({ visual: { emphasis: null }, ...o, ...(o?.visual ? { visual: { emphasis: null, ...o.visual } } : {}) })).success;
    expect(ok({ composition: 'split-screen', visual: { label: 'Antes|Después', items: ['Respuesta tardía|Respuesta inmediata', 'Olvidos|Recordatorios'] } })).toBe(true);
    expect(ok({ composition: 'split-screen', visual: { label: 'Antes', items: ['a|b', 'c|d'] } })).toBe(false);
    expect(ok({ composition: 'split-screen', visual: { label: 'A|B', items: ['sin pareja', 'c|d'] } })).toBe(false);
    expect(ok({ composition: 'bar-chart', visual: { items: ['A', 'B'], series: [1, 2] } })).toBe(false); // sin fuente
    expect(ok({ composition: 'bar-chart', visual: { items: ['A', 'B'], series: [1, 2], source: 'INEGI, 2024' } })).toBe(true);
    expect(ok({ composition: 'bar-chart', visual: { items: ['A', 'B'], series: [1], source: 'x' } })).toBe(false);
    expect(ok({ composition: 'end-card', visual: { label: null } })).toBe(false);
    expect(ok({ composition: 'end-card', visual: { label: 'WEB WIZARDS' } })).toBe(true);
    expect(ok({ composition: 'chat', visual: { items: ['¿Cuánto cuesta?', '> Hola, te ayudo'], value: 45, label: 'El cliente salió del chat' } })).toBe(true);
    expect(ok({ composition: 'notifications', visual: { items: ['uno'] } })).toBe(false);
    expect(ok({ composition: 'process', visual: { items: ['un paso con un texto larguísimo que no cabe', 'b'] } })).toBe(false);
  });
  it('los storyboards antiguos (sin series ni inverted) siguen siendo válidos', () => {
    const old = { ...scene(), visual: { ...scene().visual } } as Record<string, unknown>;
    delete old.inverted;
    delete (old.visual as Record<string, unknown>).series;
    const r = SceneSchema.safeParse(old);
    expect(r.success).toBe(true);
    expect(r.data?.inverted).toBe(false);
    expect(r.data?.visual.series).toEqual([]);
  });
  it('sceneCues: apariciones crecientes dentro de la escena y extras del chat y del calendario', async () => {
    const { sceneCues } = await import('../../src/shared/cues');
    const n = sceneCues(scene({ composition: 'notifications', visual: { items: ['a', 'b', 'c', 'd'] } }), [], 30, 120);
    expect(n.sfx).toBe('notify');
    for (let i = 1; i < n.frames.length; i++) expect(n.frames[i]!).toBeGreaterThan(n.frames[i - 1]!);
    const c = sceneCues(scene({ composition: 'chat', visual: { items: ['a', '> b'], value: 30, label: 'fin' } }), [], 30, 180);
    expect(c.extra.map((x) => x.key)).toEqual(['wait', 'end']);
    expect(c.extra[1]!.frame).toBeLessThan(180);
    const k = sceneCues(scene({ composition: 'calendar', visual: { items: ['Lun 10:00 Corte', 'Mié 13:00 Tinte'], label: 'Mañana 10:00' } }), [], 30, 150);
    expect(k.extra[0]!.key).toBe('reminder');
    expect(k.extra[0]!.frame).toBeGreaterThan(k.frames[1]!);
  });
  it('el calendario coloca las citas por día y hora', async () => {
    const { placeAppointment } = await import('../../src/remotion/director/components/Calendar');
    expect(placeAppointment('Mié 13:00 Tinte', 0)).toMatchObject({ day: 2, time: '13:00', label: 'Tinte' });
    expect(placeAppointment('Viernes 17h Revisión', 0)).toMatchObject({ day: 4, slot: 4, label: 'Revisión', status: 'ok' });
    expect(placeAppointment('✕ Mar 13:00 Consulta', 0)).toMatchObject({ day: 1, time: '13:00', label: 'Consulta', status: 'cancelled' });
    expect(placeAppointment('? Jue 15:00 Revisión', 0)).toMatchObject({ day: 3, status: 'noshow' });
    const auto = placeAppointment('Consulta', 1);
    expect(auto.day).toBeGreaterThanOrEqual(0);
    expect(auto.time).toBeNull();
  });
  it('iconos por palabra clave', async () => {
    const { iconFor } = await import('../../src/remotion/director/icons');
    expect(iconFor('WhatsApp')).toBe('chat');
    expect(iconFor('Calendario')).toBe('calendar');
    expect(iconFor('Base de clientes')).toBe('database');
    expect(iconFor('Reseñas')).toBe('star');
    expect(iconFor('xyz')).toBe('dot');
  });
  it('escenas en negativo: paleta invertida con contraste suficiente', async () => {
    const { invertStyle, STYLES } = await import('../../src/shared/director-styles');
    const { contrastRatio } = await import('../../src/shared/quality');
    for (const st of Object.values(STYLES)) {
      const inv = invertStyle(st);
      expect(inv.palette.background).not.toBe(st.palette.background);
      expect(contrastRatio(inv.palette.ink, inv.palette.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(inv.palette.ink, inv.palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(inv.palette.onPrimary, inv.palette.primary)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(inv.palette.muted, inv.palette.background), `${st.id}: etiquetas en negativo`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('Guion literal', () => {
  const prompt = `**ESCENA 1 — HOOK**\nNarración:\n"Hay negocios que están perdiendo clientes todos los días... y ni siquiera se dan cuenta."\nVisual:\n- x\n\n**ESCENA 2**\nNarración: "Un cliente pregunta. Nadie responde."\n\n- **Narración:** “La tecnología no debería complicar tu negocio.”`;
  it('extrae los bloques de narración en orden y sin tocar el texto', async () => {
    const { extractNarration } = await import('../../src/modules/director/creative/verbatim');
    expect(extractNarration(prompt)).toEqual(['Hay negocios que están perdiendo clientes todos los días… y ni siquiera se dan cuenta.', 'Un cliente pregunta. Nadie responde.', 'La tecnología no debería complicar tu negocio.']);
  });
  it('una escena por frase; los puntos suspensivos ante minúscula no cortan', async () => {
    const { extractNarration, verbatimScript } = await import('../../src/modules/director/creative/verbatim');
    const s = verbatimScript(extractNarration(prompt), { split: true });
    // Las frases muy cortas («Nadie responde.») se unen a la anterior: una escena de 1 s no se llega a ver
    expect(s.beats.map((b) => b.narration)).toEqual(['Hay negocios que están perdiendo clientes todos los días… y ni siquiera se dan cuenta.', 'Un cliente pregunta. Nadie responde.', 'La tecnología no debería complicar tu negocio.']);
    expect(s.beats[0]!.purpose).toBe('hook');
    expect(s.beats[2]!.purpose).toBe('payoff');
  });
  it('acepta prompts largos (guiones completos)', () => {
    expect(VideoRequestSchema.safeParse({ prompt: 'x'.repeat(4500) }).success).toBe(true);
  });
});

describe('Control de calidad', () => {
  const sbOf = (scenes: Scene[], style: 'brutalist-signal' | 'explainer-motion' = 'brutalist-signal') =>
    StoryboardSchema.parse({ version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style, scenes });
  it('ninguna paleta de estilo tiene problemas de contraste', async () => {
    const { checkQuality } = await import('../../src/shared/quality');
    const { STYLES } = await import('../../src/shared/director-styles');
    for (const style of Object.keys(STYLES)) {
      const sb = { ...sbOf([scene({ id: 's1' }), scene({ id: 's2', inverted: true, composition: 'checklist', visual: { items: ['a', 'b'] } }), scene({ id: 's3' })]), style: style as 'brutalist-signal' };
      const r = checkQuality(sb, { format: '9:16', language: 'es' });
      expect(r.issues.filter((i) => i.check === 'contrast' && i.level === 'error')).toEqual([]);
    }
  });
  it('detecta palabras que no caben, tildes que faltan, poca variedad y animaciones cortadas', async () => {
    const { checkQuality } = await import('../../src/shared/quality');
    const sb = sbOf([
      scene({ id: 's1', onScreenText: 'AUTOMATIZACIÓNPROFESIONALIZADA', visual: { emphasis: null } }),
      scene({ id: 's2', narration: 'Tambien funciona de de noche.' }),
      scene({ id: 's3', composition: 'chat', durationSec: 2, visual: { emphasis: null, items: ['a', 'b', 'c'], value: 30, label: 'fin' } }),
      scene({ id: 's4' }),
      scene({ id: 's5', composition: 'checklist', visual: { items: ['aa', 'bb'] } }),
      scene({ id: 's6' }),
    ]);
    const r = checkQuality(sb, { format: '9:16', language: 'es' });
    const text = r.issues.map((i) => i.message).join('\n');
    expect(text).toContain('no cabe');
    expect(text).toContain('«Tambien» → «también»');
    expect(text).toContain('palabra repetida');
    expect(text).toContain('chat necesita');
    expect(text).toContain('presentación de diapositivas');
    expect(r.status).toBe('error');
    expect(r.score).toBeLessThan(70);
  });
  it('un storyboard limpio puntúa alto', async () => {
    const { checkQuality } = await import('../../src/shared/quality');
    const sb = sbOf([
      scene({ id: 's1', durationSec: 4 }),
      scene({ id: 's2', composition: 'checklist', durationSec: 4, narration: 'Responde rápido y agenda la cita.', onScreenText: 'Dos claves', visual: { emphasis: null, items: ['Responde rápido', 'Agenda la cita'] } }),
      scene({ id: 's3', composition: 'flow', durationSec: 4, narration: 'Conecta WhatsApp con tu calendario.', onScreenText: 'Todo conectado', visual: { emphasis: null, items: ['WhatsApp', 'Calendario'] } }),
    ]);
    const r = checkQuality(sb, { format: '9:16', language: 'es' });
    expect(r.issues.filter((i) => i.level !== 'info')).toEqual([]);
    expect(r.score).toBeGreaterThanOrEqual(95);
  });
});

describe('Fase 6 — audio', () => {
  it('banda sonora sintetizada: duración exacta, sin NaN, sin saturar, con señal y determinista', async () => {
    const { synthMusic } = await import('../../src/modules/director/music-synth');
    const { STYLES } = await import('../../src/shared/director-styles');
    for (const st of Object.values(STYLES)) {
      const o = { durationSec: 6, sampleRate: 16000, sound: st.sound, sceneStarts: [0, 2, 4], inverted: [false, true, false] };
      const [L, R] = synthMusic(o);
      expect(L!.length).toBe(96000);
      let peak = 0;
      let energy = 0;
      for (let i = 0; i < L!.length; i++) {
        expect(Number.isFinite(L![i]!) && Number.isFinite(R![i]!)).toBe(true);
        peak = Math.max(peak, Math.abs(L![i]!), Math.abs(R![i]!));
        energy += L![i]! * L![i]!;
      }
      expect(peak).toBeLessThanOrEqual(1);
      expect(energy / L!.length).toBeGreaterThan(1e-4);
      expect(synthMusic(o)[0]![5000]).toBe(L![5000]);
    }
  });
  it('efectos nuevos cortos y sin saturar', () => {
    for (const t of ['notify', 'click', 'impact', 'rise'] as const) {
      const c = synthSfx(t, 48000);
      expect(c.length).toBeGreaterThan(100);
      expect(c.length).toBeLessThan(48000);
      expect(Math.max(...Array.from(c, Math.abs))).toBeLessThanOrEqual(1);
    }
  });
  it('elige música: biblioteca acorde al estilo, sintetizada si no hay pistas, ninguna si se desactiva', async () => {
    const { pickMusic } = await import('../../src/modules/director/renderer');
    const timeline = { style: 'brutalist-signal', fps: 30, scenes: [] } as unknown as import('../../src/shared/storyboard').DirectorTimeline;
    const track = (id: string, mood: string) => ({ id, file: `${id}.mp3`, title: id, artist: 'a', license: 'CC BY 4.0', attributionRequired: true, mood, testOnly: false });
    expect(pickMusic({ request: req, timeline, projectId: 'p', tracks: [] }).source).toBe('synth');
    expect(pickMusic({ request: { ...req, music: false }, timeline, projectId: 'p', tracks: [] }).source).toBe('none');
    const lib = pickMusic({ request: { ...req, musicMode: 'library' }, timeline, projectId: 'p', tracks: [] });
    expect(lib.source).toBe('none');
    expect(lib.warning).toContain('library/music');
    const m = pickMusic({ request: req, timeline, projectId: 'p', tracks: [track('calma-1', 'calma'), track('beat-1', 'electrónica minimal')] });
    expect(m.source === 'library' && m.track.id).toBe('beat-1');
    expect(pickMusic({ request: { ...req, musicMode: 'synth' }, timeline, projectId: 'p', tracks: [track('beat-1', 'electronica')] }).source).toBe('synth');
  });
});

describe('Voz neuronal (Piper)', () => {
  it('sin binario o sin modelos, Piper no está disponible', async () => {
    const { PiperVoice } = await import('../../src/modules/director/voice');
    expect(PiperVoice.available('/no/existe/piper', '/no/existe')).toBe(false);
  });
  it('MultiVoice: voz por defecto del primer proveedor y cada voz a su motor', async () => {
    const { MultiVoice } = await import('../../src/modules/director/voice');
    const calls: string[] = [];
    const fake = (name: string, def: string) => ({
      name,
      defaultVoice: () => def,
      listVoices: async () => [{ id: def, name: def, locale: 'es_MX' }],
      synthesize: async (_t: string, o: { voice: string }) => (calls.push(`${name}:${o.voice}`), { samples: new Float32Array(1), sampleRate: 48000, durationSec: 0, cached: true }),
    });
    const m = new MultiVoice([fake('piper', 'piper:es_MX-claude-high'), fake('macos-say', 'Paulina')]);
    expect(m.defaultVoice('es')).toBe('piper:es_MX-claude-high');
    expect((await m.listVoices()).map((v) => v.id)).toEqual(['piper:es_MX-claude-high', 'Paulina']);
    await m.synthesize('hola', { voice: 'piper:es_MX-claude-high', speed: 1 });
    await m.synthesize('hola', { voice: 'Paulina', speed: 1 });
    expect(calls).toEqual(['piper:piper:es_MX-claude-high', 'macos-say:Paulina']);
  });
});

describe('Natural Voice Engine', () => {
  it('analiza el guion: gancho, pregunta, cambio de contexto, frase clave y remate, con pausas por sentido', async () => {
    const { analyzeNarration } = await import('../../src/shared/narration');
    const segs = analyzeNarration({
      scenes: [
        { id: 's1', narration: 'Hay negocios que pierden clientes todos los días… y ni siquiera se dan cuenta.', onScreenText: 'ESTÁS PERDIENDO CLIENTES' },
        { id: 's2', narration: '¿Por qué pasa esto? Pero el problema no siempre es conseguir más clientes.' },
        { id: 's3', narration: 'Un cliente pregunta por tus servicios, nadie responde a tiempo, se olvida de agendar o termina contratando a la competencia.' },
        { id: 's4', narration: 'La oportunidad está en no perder los que ya tienes.' },
      ],
    });
    expect(segs.map((s) => s.role)).toEqual(['hook', 'question', 'transition', 'list', 'payoff']);
    expect(segs[0]!.innerPauses.length).toBe(1); // los puntos suspensivos llevan pausa interna
    expect(segs[1]!.pauseAfterMs).toBeGreaterThan(segs[3]!.pauseAfterMs - 200);
    expect(segs[4]!.pauseAfterMs).toBe(0);
    expect(segs[0]!.emphasis.length).toBeGreaterThan(0);
    expect(segs.every((s) => s.instruction.length > 20)).toBe(true);
  });
  it('el estilo escala pausas y ritmo', async () => {
    const { analyzeNarration } = await import('../../src/shared/narration');
    const sc = [{ id: 's1', narration: 'Primera frase con gancho. Segunda frase clara. Y un remate final.' }];
    const tight = analyzeNarration({ scenes: sc, style: { expressiveness: 0, intensity: 0.5, pauses: 'tight' } });
    const relaxed = analyzeNarration({ scenes: sc, style: { expressiveness: 1, intensity: 0.5, pauses: 'relaxed' } });
    expect(relaxed[0]!.pauseAfterMs).toBeGreaterThan(tight[0]!.pauseAfterMs);
    expect(Math.abs(relaxed[2]!.rate - 1)).toBeGreaterThan(Math.abs(tight[2]!.rate - 1));
  });
  it('SSML de Azure: pausas, ritmo por frase y énfasis con prosodia, texto escapado', async () => {
    const { AzureProvider } = await import('../../src/modules/director/narration/providers');
    const { analyzeNarration } = await import('../../src/shared/narration');
    const segs = analyzeNarration({ scenes: [{ id: 's1', narration: 'Hay negocios & clientes… que nunca vuelven. Y eso duele.' }] });
    const x = AzureProvider.ssml(segs, 'azure:es-MX-JorgeNeural', 1, 0.8);
    expect(x).toContain('<voice name="es-MX-JorgeNeural">');
    expect(x).toContain('&amp;');
    expect(x).toMatch(/<break time="\d+ms"\/>/);
    expect(x).toMatch(/<prosody pitch="\+\d+%"/);
  });
  it('postproducción: nivela, sin saturar y recorta silencios internos largos', async () => {
    const { processVoiceSegment, capSilences, speechRmsDb } = await import('../../src/modules/audio/voice-chain');
    const fs = 48000;
    const tone = (sec: number, amp: number) => Float32Array.from({ length: fs * sec }, (_, i) => Math.sin((2 * Math.PI * 180 * i) / fs) * amp * (0.6 + 0.4 * Math.sin(i / 900)));
    const gap = new Float32Array(fs * 2);
    const x = new Float32Array([...tone(1, 0.05), ...gap, ...tone(1, 0.6)]);
    const capped = capSilences(x, fs, 400);
    expect(capped.length / fs).toBeLessThan(2.6);
    const y = processVoiceSegment(x, fs);
    expect(Math.max(...Array.from(y, Math.abs))).toBeLessThan(1);
    expect(Math.abs(speechRmsDb(y, fs) + 20)).toBeLessThan(1.5);
  });
  it('métricas de prosodia: una voz plana puntúa menos que una con entonación', async () => {
    const { prosodyReport } = await import('../../src/modules/director/narration/metrics');
    const fs = 16000;
    const voice = (f0: (t: number) => number) => {
      let ph = 0;
      return Float32Array.from({ length: fs * 2 }, (_, i) => ((ph += (2 * Math.PI * f0(i / fs)) / fs), Math.sin(ph) * 0.3 + Math.sin(2 * ph) * 0.15));
    };
    const flat = prosodyReport([{ samples: voice(() => 120), words: 5 }, { samples: voice(() => 120), words: 5 }], fs);
    const lively = prosodyReport([{ samples: voice((t) => 120 * 2 ** ((4 * Math.sin(t * 3)) / 12)), words: 5 }, { samples: voice((t) => 140 * 2 ** ((-3 * t) / 12)), words: 5 }], fs);
    expect(flat.withinStd).toBeLessThan(0.5);
    expect(lively.withinStd).toBeGreaterThan(1.5);
    expect(lively.liveliness).toBeGreaterThan(flat.liveliness);
  });
  it('la línea de tiempo usa la pausa por sentido y el respiro visual en lugar de ralentizar la voz', () => {
    const sb = StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'explainer-motion',
      scenes: [scene({ id: 's1' }), scene({ id: 's2', composition: 'checklist', visual: { items: ['a', 'b'] } }), scene({ id: 's3' })],
    });
    const mk = (gap?: number, hold?: number) => sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(10), durationSec: 2, words: [], gapAfter: gap, holdAfter: hold }));
    const base = buildTimeline({ request: req, storyboard: sb, audio: mk(), images: new Map() }).durationSec;
    const longer = buildTimeline({ request: req, storyboard: sb, audio: mk(0.8, 1), images: new Map() }).durationSec;
    expect(longer).toBeGreaterThan(base + 2.5);
  });
});

describe('Protección contra código viejo', () => {
  it('la huella cambia al modificar un archivo de código y no con la interfaz web', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { codeFingerprint } = await import('../../src/shared/code-version');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-fp-'));
    fs.mkdirSync(path.join(root, 'src', 'app', 'web'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;');
    const before = codeFingerprint(root);
    fs.writeFileSync(path.join(root, 'src', 'app', 'web', 'b.tsx'), 'export const b = 2;');
    expect(codeFingerprint(root)).toBe(before);
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 12345;');
    expect(codeFingerprint(root)).not.toBe(before);
  });
});

describe('Render incremental por componente', () => {
  it('cada composición tiene su archivo y sus dependencias se leen de los import', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { COMPONENT_FILES, dependencyClosure } = await import('../../src/modules/director/code-deps');
    const { COMPOSITIONS } = await import('../../src/shared/storyboard');
    const dir = path.resolve('src/remotion/director');
    for (const c of COMPOSITIONS) expect(fs.existsSync(path.join(dir, COMPONENT_FILES[c]))).toBe(true);
    const deps = dependencyClosure([path.join(dir, COMPONENT_FILES['data-scatter'])]).map((f) => path.basename(f));
    expect(deps).toEqual(expect.arrayContaining(['DataScatter.tsx', 'InfoCards.tsx', 'kit.tsx', 'cues.ts', 'icons.tsx']));
    expect(deps).not.toContain('Chat.tsx');
  });
  it('la huella depende de las composiciones usadas', async () => {
    const { codeVersionFor } = await import('../../src/modules/director/code-deps');
    expect(codeVersionFor(['chat'])).toBe(codeVersionFor(['chat']));
    expect(codeVersionFor(['chat'])).not.toBe(codeVersionFor(['funnel']));
    expect(codeVersionFor(['chat', 'funnel'])).toBe(codeVersionFor(['funnel', 'chat']));
  });
  it('planSegments usa la huella de la escena y de la anterior si entra con transición', () => {
    const sb = StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'explainer-motion',
      scenes: [scene({ id: 's1' }), scene({ id: 's2', composition: 'checklist', transition: 'cut', visual: { items: ['a', 'b'] } }), scene({ id: 's3', transition: 'wipe' })],
    });
    const audio = sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(10), durationSec: 2, words: [] }));
    const { timeline } = buildTimeline({ request: req, storyboard: sb, audio, images: new Map() });
    const asked: string[][] = [];
    planSegments(timeline, (c) => (asked.push(c), c.join('+')), 'standard');
    expect(asked).toEqual([['kinetic-title'], ['checklist'], ['kinetic-title', 'checklist']]);
  });
});

describe('Fase 1 — inteligencia creativa', () => {
  const llmScene = (o: Record<string, unknown>) => ({ narration: 'Una frase de prueba con suficientes palabras para la escena.', onScreenText: 'Titular breve', composition: 'kinetic-title', emphasis: null, items: [], series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, data: null, media: null, inverted: false, camera: 'none', transition: 'cut', sfx: 'none', ...o });
  const brief = { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab', hook: 'abc', title: 'T' };
  const script = { beats: [1, 2, 3].map(() => ({ narration: 'Una frase de prueba con suficientes palabras para la escena.', purpose: 'explanation' as const })) };

  it('el storyboard pasa por el control de calidad y la IA corrige los avisos (se queda con la versión mejor)', async () => {
    const { LLMStoryboardGenerator } = await import('../../src/modules/director/creative/storyboard');
    const labels: string[] = [];
    const prompts: string[] = [];
    const bad = [llmScene({}), llmScene({ composition: 'checklist', onScreenText: 'Un titular larguísimo con demasiadas palabras', items: ['Texto largo número uno', 'Texto largo número dos', 'Texto largo número tres', 'Texto largo número cuatro'] }), llmScene({ composition: 'process', items: ['a', 'b'] })];
    const good = [llmScene({}), llmScene({ composition: 'checklist', items: ['Una', 'Dos'] }), llmScene({ composition: 'process', items: ['a', 'b'] })];
    const llm = {
      name: 'stub',
      generate: async (o: { label: string; user: string }) => {
        labels.push(o.label);
        prompts.push(o.user);
        if (o.label.startsWith('el storyboard') && !o.label.includes('calidad')) return { scenes: bad };
        if (o.label === 'el storyboard (calidad)') return { scenes: good };
        // corrección ortográfica: devuelve los textos sin cambios
        return { scenes: good.map((s) => ({ narration: s.narration, onScreenText: s.onScreenText, emphasis: null, items: s.items, label: null })) };
      },
    };
    const gen = new LLMStoryboardGenerator(llm as never);
    const sb = await gen.storyboard({ ...req, durationSec: 15 }, brief, script);
    expect(labels).toContain('el storyboard (calidad)');
    expect(prompts.find((p, i) => labels[i] === 'el storyboard (calidad)')).toContain('quality check found');
    expect(sb.scenes[1]!.visual.items).toEqual(['Una', 'Dos']);
    expect(gen.lastQuality!.after).toBeGreaterThanOrEqual(gen.lastQuality!.before);
    expect(prompts[0]).toContain('Timing and text budgets');
  });
  it('el concepto filtra componentes desconocidos, acota la recomendación y se inyecta en las etapas', async () => {
    const { LLMConceptDirector, conceptBrief } = await import('../../src/modules/director/creative/concept');
    const c = { title: 'Memoria', metaphor: 'El negocio como un cerebro que olvida', visualMotif: 'Una red de puntos que se conecta', arc: 'olvido → revelación → sistema', signatureComponents: ['data-scatter', 'inventado', 'query'], rhythm: 'oscuro al giro', why: 'cercano' };
    const llm = { name: 'stub', generate: async () => ({ concepts: [c, { ...c, title: 'Otro' }], recommended: 7 }) };
    const r = await new LLMConceptDirector(llm as never).propose(req);
    expect(r.recommended).toBe(1);
    expect(r.concepts[0]!.signatureComponents).toEqual(['data-scatter', 'query']);
    expect(conceptBrief(r.concepts[0]!)).toContain('El negocio como un cerebro que olvida');
    expect(conceptBrief(null)).toBe('');
    expect(VideoRequestSchema.parse({ prompt: 'una idea suficiente', concept: r.concepts[0] }).concept?.title).toBe('Memoria');
  });
  it('el validador avisa de cifras sin fuente y de poca diversidad', async () => {
    const { checkQuality } = await import('../../src/shared/quality');
    const sb = StoryboardSchema.parse({
      version: 1,
      title: 'T',
      brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' },
      hook: 'abc',
      style: 'explainer-motion',
      scenes: [
        scene({ id: 's1' }),
        scene({ id: 's2', composition: 'checklist', visual: { items: ['Ahorra 40%', 'Gana más'] } }),
        scene({ id: 's3' }),
        scene({ id: 's4', composition: 'checklist', visual: { items: ['a', 'b'] } }),
        scene({ id: 's5' }),
      ],
    });
    const text = checkQuality(sb, { format: '9:16', language: 'es' }).issues.map((i) => i.message).join('\n');
    expect(text).toContain('cifra sin fuente («Ahorra 40%»)');
    expect(text).toContain('componentes distintos');
  });
});

describe('Fase 4 — sistema de diseño común', () => {
  it('cada estilo del Director produce una marca válida para el Smart Video Editor', async () => {
    const fs = await import('node:fs');
    const { brandFromStyle, loadBrand } = await import('../../src/shared/brand-loader');
    const { BrandSchema } = await import('../../src/shared/brand');
    const { STYLES } = await import('../../src/shared/director-styles');
    const { contrastRatio } = await import('../../src/shared/quality');
    for (const id of Object.keys(STYLES)) {
      const b = BrandSchema.parse(brandFromStyle(id));
      expect(contrastRatio(b.colors.black, b.colors.ivory)).toBeGreaterThanOrEqual(4.5);
      expect(b.fonts.display.files.length).toBeGreaterThan(0);
      for (const f of [...b.fonts.display.files, ...b.fonts.text.files]) expect(fs.existsSync(`public/${f.file}`)).toBe(true);
    }
    const signal = loadBrand('style:brutalist-signal');
    expect(signal.colors.gold).toBe(STYLES['brutalist-signal']!.palette.primary);
    expect(signal.name).toBe('JONATAN CONSTANTINO');
    expect(() => loadBrand('style:no-existe')).toThrow();
  });
});

describe('Fase 4 — sonido que sigue la estructura', () => {
  it('cambios del motivo y giros a escenas oscuras se reflejan en la música', async () => {
    const { motifChangeTimes } = await import('../../src/modules/director/renderer');
    const { synthMusic } = await import('../../src/modules/director/music-synth');
    const { STYLES } = await import('../../src/shared/director-styles');
    const tl = { fps: 30, motif: { kind: 'counter', position: 'top-right', hideIn: [], states: { s1: 'DÍA 1', s3: 'DÍA 1', s4: 'DÍA 2' } }, scenes: [0, 60, 120, 180].map((f, i) => ({ startFrame: f, scene: { id: `s${i + 1}` } })) } as unknown as import('../../src/shared/storyboard').DirectorTimeline;
    expect(motifChangeTimes(tl)).toEqual([6]);
    const base = { durationSec: 8, sampleRate: 16000, sound: STYLES['brutalist-signal']!.sound, sceneStarts: [0, 2, 4, 6] };
    const flat = synthMusic({ ...base, inverted: [false, false, false, false] });
    const turn = synthMusic({ ...base, inverted: [false, false, true, false], motifChanges: [6] });
    // Energía justo antes del giro (3,2–4 s): la subida la aumenta
    const energy = (x: Float32Array, a: number, b: number) => { let e = 0; for (let i = a * 16000; i < b * 16000; i++) e += x[i]! * x[i]!; return e; };
    // Relativa a un tramo de referencia (la música se normaliza por pico): antes del giro hay más energía
    const rel = (x: Float32Array) => energy(x, 3.2, 4) / energy(x, 1, 1.8);
    expect(rel(turn[0]!)).toBeGreaterThan(rel(flat[0]!) * 1.2);
  });
});

describe('Conectores de capas', () => {
  it('salen del borde de la caja hacia el destino', async () => {
    const { edgePoint } = await import('../../src/remotion/director/layers/LayerView');
    expect(edgePoint({ x: 0, y: 0, w: 100, h: 40 }, 500, 20)).toEqual([100, 20]);
    expect(edgePoint({ x: 0, y: 0, w: 100, h: 40 }, 50, 500, 5)).toEqual([50, 45]);
  });
});

describe('Control de pronunciación', () => {
  it('detecta palabras omitidas o mal articuladas y tolera cifras y flexiones', async () => {
    const { comparePronunciation, acceptable } = await import('../../src/modules/director/narration/verify');
    expect(comparePronunciation('Algunas personas nunca reciben respuesta a tiempo.', 'Algunas personas nunca recibiendo expuesta a tiempo.').missing).toEqual(['reciben', 'respuesta']);
    expect(comparePronunciation('Con esos tres datos puedes empezar.', 'Unesos tres datos puedes empezar.').missing).toEqual(['con', 'esos']);
    // whisper escribe cifras donde la voz dijo palabras: no cuenta como error
    expect(acceptable(comparePronunciation('De cien consultas, treinta y cinco agendan.', 'De 100 consultas, 35 agendas.'))).toBe(true);
    expect(acceptable(comparePronunciation('Imagina que recibes consultas.', 'Imagina que recibe consultas.'))).toBe(true);
  });
  it('Chatterbox divide las frases largas en sus comas', async () => {
    const { ChatterboxProvider } = await import('../../src/modules/director/narration/providers');
    const long = 'Haz este ejercicio durante los próximos siete días: registra cuántas personas te contactan, cuántas terminan comprando o agendando y cuántas no regresan o no se presentan, y también cuántas vuelven a escribir después de un mes sin noticias.';
    const chunks = ChatterboxProvider.chunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toBe(long);
    for (const c of chunks) expect(c.split(/\s+/).length).toBeLessThanOrEqual(34);
    expect(ChatterboxProvider.chunks('Frase corta de prueba.')).toEqual(['Frase corta de prueba.']);
  });
});

describe('Storyboard primero y puesta en escena', () => {
  const base = { version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style: 'experimental' } as const;
  const legacy = (s: Scene) => {
    const { purpose: _p, staging: _s, ...rest } = s;
    return rest;
  };
  it('los storyboards anteriores (sin treatment, purpose ni staging) siguen siendo válidos', () => {
    const sb = StoryboardSchema.parse({ ...base, scenes: [legacy(scene({ id: 's1' })), legacy(scene({ id: 's2', composition: 'checklist', visual: { items: ['a', 'b'] } })), legacy(scene({ id: 's3' }))] });
    expect(sb.treatment).toBeNull();
    expect(sb.scenes[0]!.purpose).toBeNull();
    expect(sb.scenes[0]!.staging).toBeNull();
  });
  it('staging completa los valores por defecto y rechaza valores desconocidos', () => {
    const sb = StoryboardSchema.parse({
      ...base,
      treatment: { idea: 'La fricción cuesta ventas', hook: 'Pierdes dinero sin saberlo', concept: 'El camino del cliente con obstáculos' },
      scenes: [scene({ id: 's1', staging: { anchor: 'bottom' } as never }), scene({ id: 's2', composition: 'checklist', visual: { items: ['a', 'b'] } }), scene({ id: 's3' })],
    });
    expect(sb.scenes[0]!.staging).toEqual({ backdrop: 'auto', anchor: 'bottom', headline: 'show', hold: false, type: 'style' });
    expect(sb.treatment!.references).toEqual([]);
    expect(() => StoryboardSchema.parse({ ...base, scenes: [scene({ id: 's1', staging: { backdrop: 'loud' } as never }), scene({ id: 's2' }), scene({ id: 's3' })] })).toThrow();
  });
});
