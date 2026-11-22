import { describe, expect, it } from 'vitest';
import type { Word } from '../../src/shared/schemas';
import { analyzeTranscript, brollCandidates } from '../../src/modules/editorial/analyze';
import { findRepetitions, findRetakes, planCuts, remapWords, splitSentences, srcToOut } from '../../src/modules/editorial/cuts';
import { lookupConcept } from '../../src/modules/editorial/lexicon';
import { findNumbers } from '../../src/modules/editorial/text';
import { EditSettingsSchema } from '../../src/shared/schemas';

/** Construye palabras con tiempos a partir de una frase (0.3 s por palabra, pausas con "|"). */
function words(text: string, start = 0, gapPause = 1.0): Word[] {
  const out: Word[] = [];
  let t = start;
  for (const tok of text.split(' ')) {
    if (tok === '|') {
      t += gapPause;
      continue;
    }
    out.push({ text: tok, start: t, end: t + 0.28, confidence: 0.95, suspect: false });
    t += 0.3;
  }
  return out;
}

const settings = EditSettingsSchema.parse({});

describe('detección de cifras', () => {
  it('detecta porcentajes, moneda y años', () => {
    const n = findNumbers('el precio subió un 25% en 2024 y cuesta $300 pesos'.split(' '));
    expect(n.map((x) => x.display)).toEqual(['25%', '2024', '$300']);
    expect(n[1]!.unit).toBe('year');
  });
  it('detecta cifras escritas en palabras', () => {
    const n = findNumbers('aumentó un veinte por ciento'.split(' '));
    expect(n[0]!.value).toBe(20);
    expect(n[0]!.unit).toBe('percent');
  });
  it('detecta millones', () => {
    const n = findNumbers('hay 3 millones de personas'.split(' '));
    expect(n[0]!.value).toBe(3_000_000);
  });
});

describe('léxico de conceptos', () => {
  it('reconoce plurales y acentos', () => {
    expect(lookupConcept('Manzanas.')?.id).toBe('manzana');
    expect(lookupConcept('pescador,')?.query).toContain('fish');
    expect(lookupConcept('inflación')?.id).toBe('inflacion');
    expect(lookupConcept('xyzabc')).toBeNull();
  });
});

describe('jump cuts', () => {
  it('detecta repeticiones evidentes', () => {
    const w = words('el el agricultor no quería');
    const r = findRepetitions(w);
    expect(r).toHaveLength(1);
    expect(r[0]!.detail).toBe('el');
  });
  it('no elimina repeticiones enfáticas como "no no"', () => {
    expect(findRepetitions(words('no no es así'))).toHaveLength(0);
  });
  it('detecta tomas repetidas y conserva la última', () => {
    const w = [...words('El dinero no tiene valor por |'), ...words('El dinero no tiene valor por sí mismo.', 4)];
    const r = findRetakes(splitSentences(w));
    expect(r).toHaveLength(1);
    expect(r[0]!.srcStart).toBe(0);
  });
  it('recorta pausas largas manteniendo una pausa natural y alinea a frames', () => {
    const w = [...words('Hola a todos.'), ...words('Hoy hablamos de dinero.', 3.0)];
    const plan = planCuts({ words: w, silences: [{ start: 0.9, end: 3.0 }], speech: [], duration: 5, fps: 30, settings: settings.cuts });
    expect(plan.outputDuration).toBeLessThan(4.2);
    expect(plan.removed.some((r) => r.reason === 'silence')).toBe(true);
    for (const s of plan.segments) {
      expect(Math.abs(s.srcStart * 30 - Math.round(s.srcStart * 30))).toBeLessThan(1e-6);
      expect(Math.abs(s.outStart * 30 - Math.round(s.outStart * 30))).toBeLessThan(1e-6);
    }
    // Ninguna palabra queda cortada
    const remapped = remapWords(w, plan.segments);
    expect(remapped).toHaveLength(w.length);
    expect(srcToOut(w[3]!.start, plan.segments)).not.toBeNull();
  });
  it('no corta huecos con voz no transcrita larga', () => {
    const w = [...words('Primera frase.'), ...words('Segunda frase.', 4)];
    const plan = planCuts({ words: w, silences: [], speech: [{ start: 0.7, end: 3.8 }], duration: 5, fps: 30, settings: settings.cuts });
    expect(plan.removed.filter((r) => r.reason === 'silence')).toHaveLength(0);
  });
});

describe('motor editorial', () => {
  const w = words('Imagina que eres pescador y quieres comprar manzanas. ¿Cuánto cuesta realmente? El precio subió un 25% en 2024. En resumen, el dinero es una herramienta.');
  const a = analyzeTranscript(w);
  it('etiqueta momentos con razones editoriales', () => {
    expect(a.moments[0]!.tags).toContain('hook');
    expect(a.moments[0]!.tags).toContain('example');
    expect(a.moments[1]!.tags).toContain('question');
    expect(a.moments[2]!.tags).toContain('number');
    expect(a.moments[3]!.tags).toContain('conclusion');
    for (const m of a.moments) expect(m.reasons.length).toBeGreaterThan(0);
  });
  it('propone B-roll para "pescador" y "manzanas" en orden', () => {
    const c = brollCandidates(a).filter((x) => x.momentIndex === 0).map((x) => x.concept.id);
    expect(c).toEqual(['pescador', 'manzana']);
  });
  it('no ilustra expresiones idiomáticas', () => {
    const b = analyzeTranscript(words('Todo el mundo sabe que esto es pan comido.'));
    expect(b.moments[0]!.concepts).toHaveLength(0);
  });
});

import { naturalPhrase } from '../../src/modules/editorial/planner';
describe('frases de tarjetas', () => {
  it('produce frases naturales sin muletillas iniciales', () => {
    expect(naturalPhrase('En resumen, el dinero es una herramienta para intercambiar valor.'.split(' '), 7)).toBe('El dinero es una herramienta para intercambiar');
    expect(naturalPhrase('Primero, el dinero facilita el comercio.'.split(' '))).toBe('El dinero facilita el comercio');
  });
});
