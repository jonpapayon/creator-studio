import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeNarration, type NarrationSegment } from '../../src/shared/narration';
import { applyPronunciations, directionInstruction, directionOf, elevenSettings, elevenTag, VOICE_PRESETS } from '../../src/shared/voice-direction';
import { contextFor, renderSegments, segmentAudioKey } from '../../src/modules/director/narration/engine';
import type { NarrationProvider, RenderContext } from '../../src/modules/director/narration/providers';
import { ElevenLabsProvider, explainError } from '../../src/modules/director/narration/elevenlabs';

const uid = () => crypto.randomBytes(4).toString('hex');

describe('Dirección de voz', () => {
  it('hay 8 presets y el predeterminado es mexicano conversacional', () => {
    expect(VOICE_PRESETS).toHaveLength(8);
    expect(directionOf(undefined).preset).toBe('mx-conversational');
    expect(directionOf(undefined).accent).toBe('es-MX');
  });
  it('los campos guardados mandan sobre el preset, y el idioma corrige el acento', () => {
    const d = directionOf({ preset: 'documentary', emotion: 'warm' } as never, 'es');
    expect(d.narrationStyle).toBe('documentary');
    expect(d.emotion).toBe('warm');
    expect(directionOf({ accent: 'es-MX' } as never, 'en').accent).toBe('en-US');
  });
  it('la instrucción pide español mexicano auténtico, no doblaje neutro', () => {
    expect(directionInstruction(directionOf(undefined), 'male')).toMatch(/México.*sin acento neutro de doblaje/);
  });
  it('ElevenLabs: v4 usa estabilidad por modos; v2 estabilidad continua y estilo acotado', () => {
    const d = directionOf({ preset: 'social' } as never);
    expect(elevenSettings(d, 'eleven_v4', 0.8).stability).toBe(0.5);
    expect(elevenSettings({ ...d, expressiveness: 0.1 }, 'eleven_v4', 0.5).stability).toBe(1);
    const v2 = elevenSettings(d, 'eleven_multilingual_v2', 0.8);
    expect(v2.stability).toBeGreaterThanOrEqual(0.25);
    expect(v2.stability).toBeLessThan(0.6);
    expect(v2.style).toBeLessThanOrEqual(0.45);
  });
  it('etiquetas de interpretación: por papel, la emoción de la frase manda y la sobria no lleva', () => {
    const d = directionOf(undefined);
    expect(elevenTag(d, 'question')).toBe('curious');
    expect(elevenTag(d, 'explanation', 'serious')).toBe('serious');
    expect(elevenTag({ ...d, expressiveness: 0.1 }, 'hook')).toBeNull();
  });
});

describe('Ajustes por frase y pronunciación', () => {
  it('el diccionario cambia solo palabras completas y conserva la puntuación', () => {
    expect(applyPronunciations('Web Wizards te ayuda. WebWizards no.', [{ from: 'Web Wizards', to: 'Uéb Uísards' }])).toBe('Uéb Uísards te ayuda. WebWizards no.');
  });
  it('analyzeNarration aplica toma, pausa, énfasis y emoción de una frase sin tocar las demás', () => {
    const scenes = [{ id: 's1', narration: 'Hola a todos los clientes. Esto es CRM sencillo… para ti.', voiceSegments: [null, { take: 3, pauseAfterMs: 900, emphasis: ['sencillo'], emotion: 'warm' as const }] }];
    const segs = analyzeNarration({ scenes, pronunciations: [{ from: 'CRM', to: 'ce erre eme' }] });
    expect(segs[0]!.take).toBe(0);
    expect(segs[1]).toMatchObject({ pos: 1, take: 3, pauseAfterMs: 900, emphasis: ['sencillo'], emotion: 'warm', userEmphasis: true });
    expect(segs[1]!.spoken).toBe('Esto es ce erre eme sencillo… para ti.');
    // La pausa interna se sitúa en el texto hablado (tras «…»)
    expect(segs[1]!.spoken.slice(segs[1]!.innerPauses[0]!.at)).toBe('para ti.');
  });
});

/** Proveedor de prueba: cuenta qué frases sintetiza. */
function fakeProvider(calls: string[]): NarrationProvider {
  return {
    name: 'fake',
    label: 'fake',
    capabilities: { emphasis: false, instructions: false, perSegmentRate: false, expressiveness: false, pauses: 'inserted', post: 'light' },
    catalog: async () => [],
    owns: () => true,
    segmentKey: (s: NarrationSegment) => `${s.spoken}|${s.take}`,
    render: async (segs) => {
      calls.push(...segs.map((s) => s.text));
      return { parts: segs.map(() => Float32Array.from({ length: 4800 }, (_, i) => 0.3 * Math.sin(i / 8))), pausesIncluded: false };
    },
  };
}

describe('Regeneración por frase', () => {
  it('editar una frase solo sintetiza esa; el resto sale de la caché', async () => {
    const tag = uid();
    const calls: string[] = [];
    const p = fakeProvider(calls);
    const mk = (second: string) => analyzeNarration({ scenes: [{ id: 's1', narration: `Primera frase ${tag}. ${second} Tercera frase ${tag}.` }] });
    const o = { voice: 'fake', speed: 1, language: 'es' as const };
    const a = mk(`Segunda frase ${tag}.`);
    await renderSegments(p, a, contextFor(o, a));
    expect(calls).toHaveLength(3);
    const b = mk(`Segunda frase corregida ${tag}.`);
    const out = await renderSegments(p, b, contextFor(o, b));
    expect(calls).toHaveLength(4);
    expect(calls[3]).toContain('corregida');
    expect(out.map((x) => x.fresh)).toEqual([false, true, false]);
    // Una nueva toma de una frase cambia solo su clave
    const c = analyzeNarration({ scenes: [{ id: 's1', narration: `Primera frase ${tag}. Segunda frase ${tag}. Tercera frase ${tag}.`, voiceSegments: [null, { take: 1 }] }] });
    const ctx = contextFor(o, c);
    expect(segmentAudioKey(p, c[0]!, ctx)).toBe(segmentAudioKey(p, a[0]!, contextFor(o, a)));
    expect(segmentAudioKey(p, c[1]!, ctx)).not.toBe(segmentAudioKey(p, a[1]!, contextFor(o, a)));
  });
  it('en modo «solo caché» falla con las frases pendientes en lugar de generarlas', async () => {
    const calls: string[] = [];
    const segs = analyzeNarration({ scenes: [{ id: 's1', narration: `Nunca generada ${uid()}.` }] });
    await expect(renderSegments(fakeProvider(calls), segs, contextFor({ voice: 'fake', speed: 1, language: 'es' }, segs), { cachedOnly: true })).rejects.toThrow(/Faltan 1 frase/);
    expect(calls).toHaveLength(0);
  });
});

describe('ElevenLabs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const style = { expressiveness: 0.6, intensity: 0.5, pauses: 'natural' as const };

  it('construye la petición: modelo, idioma, ritmo acotado, contexto vecino y clave solo en cabecera', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-key');
    vi.stubEnv('ELEVENLABS_OUTPUT_FORMAT', 'pcm_48000');
    const seen: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      const pcm = Buffer.alloc(48000 * 2 * 0.5);
      for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
      return new Response(pcm, { status: 200, headers: { 'character-cost': '42', 'request-id': 'r1' } });
    });
    const tag = uid();
    const segs = analyzeNarration({ scenes: [{ id: 's1', narration: `¿Sabías esto ${tag}? Es muy sencillo ${tag}.` }] });
    const p = new ElevenLabsProvider();
    const usage: unknown[] = [];
    const ctx: RenderContext = { ...contextFor({ voice: 'elevenlabs:VOICE123', speed: 1.4, style, language: 'es' }, segs), onUsage: (u) => usage.push(u) };
    const r = await p.render(segs, ctx);
    expect(r.parts).toHaveLength(2);
    expect(r.parts[0]!.length).toBeGreaterThan(20000); // 0,5 s a 48 kHz
    expect(seen[0]!.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/VOICE123?output_format=pcm_48000');
    expect((seen[0]!.init.headers as Record<string, string>)['xi-api-key']).toBe('test-key');
    const body = JSON.parse(String(seen[0]!.init.body));
    expect(body).toMatchObject({ model_id: 'eleven_v4', language_code: 'es', apply_text_normalization: 'auto' });
    expect(body.text).toMatch(/^\[(curious|confident|warmly)\] ¿Sabías/);
    expect(body.voice_settings.speed).toBe(1.2); // acotado al máximo del modelo
    expect(body.next_text).toContain('sencillo');
    expect(body).not.toHaveProperty('previous_text');
    expect(JSON.parse(String(seen[1]!.init.body)).previous_text).toContain('Sabías');
    expect(usage).toContainEqual(expect.objectContaining({ provider: 'elevenlabs', credits: 42 }));
    // Segunda vez: todo de la caché, sin llamadas
    await p.render(segs, ctx);
    expect(seen).toHaveLength(2);
  });

  it('la clave de caché no depende de las frases vecinas, sí de la toma y del modelo', () => {
    const p = new ElevenLabsProvider();
    const a = analyzeNarration({ scenes: [{ id: 's1', narration: 'Uno dos tres. Cuatro cinco seis.' }] });
    const b = analyzeNarration({ scenes: [{ id: 's1', narration: 'Uno dos tres. Siete ocho nueve.' }] });
    const ctx = (s: NarrationSegment[], extra = {}) => contextFor({ voice: 'elevenlabs:V', speed: 1, style: { ...style, ...extra }, language: 'es' }, s);
    expect(p.segmentKey(a[0]!, ctx(a))).toBe(p.segmentKey(b[0]!, ctx(b)));
    expect(p.segmentKey({ ...a[0]!, take: 1 }, ctx(a))).not.toBe(p.segmentKey(a[0]!, ctx(a)));
    expect(p.segmentKey(a[0]!, ctx(a, { model: 'eleven_multilingual_v2' }))).not.toBe(p.segmentKey(a[0]!, ctx(a)));
  });

  it('v2 no envía language_code y usa <break> para las pausas internas', () => {
    const p = new ElevenLabsProvider();
    const segs = analyzeNarration({ scenes: [{ id: 's1', narration: 'Mira esto… es importante.' }] });
    const r = p.request(segs[0]!, contextFor({ voice: 'elevenlabs:V', speed: 1, style: { ...style, model: 'eleven_multilingual_v2' }, language: 'es' }, segs));
    expect(r.languageCode).toBeUndefined();
    expect(r.text).toContain('<break time="0.42s" />');
  });

  it('errores claros, sin respaldo silencioso', async () => {
    expect(explainError(401, '{"detail":{"status":"invalid_api_key","message":"bad"}}').message).toMatch(/rechazó la clave/);
    expect(explainError(401, '{"detail":{"status":"quota_exceeded","message":"You have 3 credits"}}').message).toMatch(/no te quedan créditos/);
    expect(explainError(404, '{"detail":{"status":"voice_not_found"}}').message).toMatch(/la voz ya no existe/);
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    const segs = analyzeNarration({ scenes: [{ id: 's1', narration: 'Hola.' }] });
    await expect(new ElevenLabsProvider().render(segs, contextFor({ voice: 'elevenlabs:V', speed: 1, style, language: 'es' }, segs))).rejects.toThrow(/ELEVENLABS_API_KEY/);
    const cat = await new ElevenLabsProvider().catalog();
    expect(cat[0]).toMatchObject({ available: false, paid: true });
    expect(cat[0]!.reason).toMatch(/ELEVENLABS_API_KEY/);
  });
});

describe('ElevenLabs · permisos', () => {
  it('explica qué permiso le falta a la clave', () => {
    const e = explainError(401, '{"detail":{"status":"missing_permissions","message":"The API key you used is missing the permission text_to_speech to execute this operation."}}');
    expect(e.message).toMatch(/no tiene el permiso «text_to_speech»/);
  });
});

describe('ElevenLabs · plan gratuito', () => {
  it('explica que las voces de biblioteca exigen plan de pago', () => {
    const e = explainError(402, '{"detail":{"status":"payment_required","code":"paid_plan_required","message":"Free users cannot use library voices via the API. Please upgrade your subscription to use this voice."}}');
    expect(e.message).toMatch(/plan gratuito no permite usar voces de la biblioteca/);
  });
});
