import { describe, expect, it } from 'vitest';
import { composeDirection, directionId, styleFontFamilies as fontFitFamilies, STYLES, timelineStyle } from '../../src/shared/director-styles';
import { BUILTIN_STYLE_IDS, DirectionSchema, StoryboardSchema, VideoRequestSchema, type Scene } from '../../src/shared/storyboard';
import { checkQuality } from '../../src/shared/quality';
import { buildTimeline } from '../../src/modules/director/timeline';
import { proportionalWords } from '../../src/modules/director/subtitles';
import { offlineDirection, scoreStyle } from '../../src/modules/director/creative/art-director';
import { deleteCustomStyle, lookupStyle, resolveStoryboardStyles, saveCustomStyle } from '../../src/modules/director/style-registry';
import { synthMusic } from '../../src/modules/director/music-synth';
import { characterizeSfx, synthSfx } from '../../src/modules/director/sfx';

const scene = (id: string, over: Partial<Scene> = {}): Scene => ({
  id,
  durationSec: 3,
  minDurationSec: null,
  narration: 'El cielo es azul porque el aire dispersa la luz.',
  onScreenText: 'El aire dispersa el azul',
  composition: 'kinetic-title',
  camera: 'none',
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
  visual: { emphasis: 'azul', items: [], series: [], value: null, prefix: null, suffix: null, label: null, source: null, assetQuery: null, data: null, media: null },
  ...over,
});

describe('Sistema de estilos', () => {
  it('cubre las 12 direcciones creativas pedidas con lenguajes diferenciados', () => {
    const families = new Set(Object.values(STYLES).map((s) => s.family));
    for (const f of ['Editorial / Swiss Design', 'Brutalismo contemporáneo', 'Documental cinematográfico', 'Kinetic Typography', 'Comercial premium', 'Minimalismo', 'Retro / Analógico', '3D Motion Design', 'Infografía educativa', 'Creator / Talking Head', 'Experimental / Art Direction', 'Collage y mixed media']) expect(families.has(f)).toBe(true);
    // No son presets de color: cada par de estilos difiere en varias dimensiones de lenguaje
    const sig = (id: string) => {
      const s = STYLES[id]!;
      return [s.motion.kind, s.backdrop, s.captions, s.layout.grid, s.layout.density, s.rhythm.pace, s.texture.kind, s.depth, s.sound.kit, s.fonts.display, s.image.treatment, s.transitions[0]];
    };
    const ids = [...BUILTIN_STYLE_IDS];
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        if (STYLES[ids[a]!]!.family === STYLES[ids[b]!]!.family) continue;
        const diff = sig(ids[a]!).filter((v, i) => v !== sig(ids[b]!)[i]).length;
        expect(diff, `${ids[a]} vs ${ids[b]}`).toBeGreaterThanOrEqual(5);
      }
  });

  it('cada estilo carga solo fuentes existentes', () => {
    for (const s of Object.values(STYLES)) expect(fontFitFamilies(s).length).toBeGreaterThan(0);
  });

  it('compone direcciones por dimensión sin tocar el resto', () => {
    const d = DirectionSchema.parse({ base: 'documentary', blend: [{ style: 'swiss-editorial', dims: ['typography', 'layout'] }] });
    const st = composeDirection(d);
    const doc = STYLES.documentary!;
    const swiss = STYLES['swiss-editorial']!;
    expect(st.fonts).toEqual(swiss.fonts);
    expect(st.layout).toEqual(swiss.layout);
    expect(st.palette).toEqual(doc.palette);
    expect(st.motion).toEqual(doc.motion);
    expect(st.guide).toContain('COMBINED');
    expect(st.id).toBe(directionId(d));
    expect(directionId(d)).toBe(directionId(DirectionSchema.parse({ base: 'documentary', blend: [{ style: 'swiss-editorial', dims: ['typography', 'layout'] }] })));
    // Sin mezcla ni ajustes, la dirección es el propio estilo
    expect(composeDirection(DirectionSchema.parse({ base: 'minimal' }))).toBe(STYLES.minimal);
  });

  it('aplica ajustes de color y fuente', () => {
    const st = composeDirection(DirectionSchema.parse({ base: 'minimal', overrides: { palette: { accent: '#00AA55' }, displayFont: 'fraunces' } }));
    expect(st.palette.accent).toBe('#00AA55');
    expect(st.fonts.display).toContain('Fraunces');
  });

  it('la línea de tiempo lleva los estilos resueltos (principal y looks por escena)', () => {
    const direction = DirectionSchema.parse({ base: 'documentary', looks: ['explainer-motion'] });
    const sb = StoryboardSchema.parse({ version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style: 'documentary', direction, scenes: [scene('s1'), scene('s2', { look: 'explainer-motion', transition: 'slide-up', composition: 'checklist', visual: { ...scene('x').visual, items: ['Luz', 'Aire'] } }), scene('s3', { transition: 'slide-up' })] });
    const req = VideoRequestSchema.parse({ prompt: 'Una historia con datos', style: 'documentary', direction });
    const audio = sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(48000 * 2), durationSec: 2, words: proportionalWords(s.narration, 0, 2) }));
    const { timeline } = buildTimeline({ request: req, storyboard: sb, audio, images: new Map() });
    expect(Object.keys(timeline.styles!).sort()).toEqual(['documentary', 'explainer-motion']);
    // El look resuelve su propia transición (el documental no admite slide-up; la infografía sí)
    expect(timeline.scenes[1]!.scene.transition).toBe('slide-up');
    expect(timeline.scenes[2]!.scene.transition).toBe('fade');
    expect(timelineStyle(timeline, 'explainer-motion').id).toBe('explainer-motion');
    expect(timelineStyle({ style: 'no-existe' }).id).toBe('explainer-motion');
  });

  it('el ritmo del estilo cambia las pausas entre escenas (no la voz)', () => {
    const mk = (style: string) => {
      const sb = StoryboardSchema.parse({ version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style, scenes: [scene('s1'), scene('s2', { composition: 'checklist', visual: { ...scene('x').visual, items: ['Luz', 'Aire'] } }), scene('s3')] });
      const audio = sb.scenes.map((s) => ({ sceneId: s.id, samples: new Float32Array(48000), durationSec: 1, words: [], gapAfter: 0.6 }));
      return buildTimeline({ request: VideoRequestSchema.parse({ prompt: 'abcdefgh', style }), storyboard: sb, audio, images: new Map() }).durationSec;
    };
    expect(mk('creator')).toBeLessThan(mk('minimal'));
  });

  it('direcciones personalizadas: se guardan, se resuelven y se borran', () => {
    const c = saveCustomStyle({ name: 'Prueba Test Retro Swiss', direction: DirectionSchema.parse({ base: 'swiss-editorial', blend: [{ style: 'retro-analog', dims: ['texture', 'sound'] }] }) });
    try {
      expect(c.id).toBe('custom-prueba-test-retro-swiss');
      const st = lookupStyle(c.id)!;
      expect(st.name).toBe('Prueba Test Retro Swiss');
      expect(st.texture).toEqual(STYLES['retro-analog']!.texture);
      expect(st.layout).toEqual(STYLES['swiss-editorial']!.layout);
      const r = resolveStoryboardStyles({ style: c.id, direction: null, scenes: [] });
      expect(r.styles[c.id]!.sound.kit).toBe('tape');
      expect(() => saveCustomStyle({ name: 'Mala', direction: DirectionSchema.parse({ base: 'no-existe' }) })).toThrow();
    } finally {
      deleteCustomStyle(c.id);
    }
    expect(lookupStyle(c.id)).toBeUndefined();
  });
});

describe('Art Director (dirección automática)', () => {
  it('recomienda por afinidad y no repite por inercia el último estilo', () => {
    const req = { prompt: 'Manifiesto de marca con frases fuertes para un lanzamiento: motivación pura', durationSec: 20 };
    expect(offlineDirection(req, []).base).toBe('kinetic-type');
    expect(offlineDirection(req, ['kinetic-type']).base).not.toBe('kinetic-type');
    const doc = { prompt: 'La historia real de un pueblo de pescadores y su naturaleza, con personas y lugares', durationSec: 75 };
    expect(scoreStyle(doc, STYLES.documentary!, [])).toBeGreaterThan(scoreStyle(doc, STYLES.creator!, []));
  });
});

describe('Sonido por estilo', () => {
  it('todas las bandas sonoras generan audio sin silencios ni saturación', () => {
    for (const kit of ['tape', 'piano', 'cinematic', 'glitch', 'bounce'] as const) {
      const [L] = synthMusic({ durationSec: 6, sampleRate: 16000, sound: { bpm: 100, root: 57, mode: 'minor', kit, moods: [] }, sceneStarts: [0, 2, 4], inverted: [false, true, false] });
      let peak = 0;
      let energy = 0;
      for (const v of L!) {
        peak = Math.max(peak, Math.abs(v));
        energy += v * v;
      }
      expect(peak, kit).toBeLessThanOrEqual(1);
      expect(energy / L!.length, kit).toBeGreaterThan(1e-4);
    }
  });
  it('el carácter del efecto conserva la duración y cambia la señal', () => {
    const x = synthSfx('impact', 16000);
    for (const c of ['punchy', 'analog', 'glitch', 'soft'] as const) {
      const y = characterizeSfx(x, c, 16000);
      expect(y.length).toBe(x.length);
      expect(y.some((v, i) => Math.abs(v - x[i]!) > 1e-3)).toBe(true);
    }
    expect(characterizeSfx(x, 'clean', 16000)).toBe(x);
  });
});

describe('Calidad según el estilo', () => {
  it('avisa de exceso de elementos en estilos de densidad baja', () => {
    const items = ['Uno', 'Dos', 'Tres', 'Cuatro'];
    const mk = (style: string) => StoryboardSchema.parse({ version: 1, title: 'T', brief: { objective: 'abc', audience: 'abc', keyMessage: 'abc', tone: 'ab' }, hook: 'abc', style, scenes: [scene('s1'), scene('s2', { composition: 'checklist', visual: { ...scene('x').visual, emphasis: null, items } }), scene('s3')] });
    const minimal = checkQuality(mk('minimal'), { format: '9:16', language: 'es', style: STYLES.minimal });
    const swiss = checkQuality(mk('swiss-editorial'), { format: '9:16', language: 'es', style: STYLES['swiss-editorial'] });
    expect(minimal.issues.some((i) => i.message.includes('densidad'))).toBe(true);
    expect(swiss.issues.some((i) => i.message.includes('densidad'))).toBe(false);
  });
});

describe('fuentes extra y Lucide', () => {
  it('cada fuente extra tiene sus archivos en public/fonts y medida CHAR_EM', async () => {
    const fs = await import('node:fs');
    const { EXTRA_FONTS, DIRECTOR_FONT_FILES } = await import('../../src/shared/director-styles');
    for (const f of EXTRA_FONTS) {
      for (const w of f.weights) {
        expect(DIRECTOR_FONT_FILES.some((x) => x.file === `fonts/${f.slug}-${w}.woff2`)).toBe(true);
        expect(fs.existsSync(`public/fonts/${f.slug}-${w}.woff2`)).toBe(true);
      }
      expect(f.charEm).toBeGreaterThan(0.3);
    }
  });
  it('reconoce iconos de Lucide por nombre', async () => {
    const { isLucideIcon } = await import('../../src/remotion/director/icons');
    expect(isLucideIcon('hand-coins')).toBe(true);
    expect(isLucideIcon('no-such-icon-xyz')).toBe(false);
  });
});
