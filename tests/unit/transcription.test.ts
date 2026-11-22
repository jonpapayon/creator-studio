import { describe, expect, it } from 'vitest';
import { energyProfile } from '../../src/modules/analysis/silence';
import { alignWithScript } from '../../src/modules/transcription/script-align';
import { srtTime, toSrt, wordsToSrtCues } from '../../src/modules/transcription/srt';
import { buildTranscript, refineWithEnergy, tokensToWords } from '../../src/modules/transcription/words';
import type { WhisperRaw } from '../../src/modules/transcription/whisper';

const raw: WhisperRaw = {
  result: { language: 'es' },
  transcription: [
    {
      offsets: { from: 0, to: 3000 },
      text: ' Imagina que eres pescador,',
      tokens: [
        { text: '[_BEG_]', offsets: { from: 0, to: 0 }, p: 0.9 },
        { text: ' Imag', offsets: { from: 500, to: 700 }, p: 0.6 },
        { text: 'ina', offsets: { from: 700, to: 900 }, p: 0.99 },
        { text: ' que', offsets: { from: 900, to: 1100 }, p: 0.97 },
        { text: ' eres', offsets: { from: 1100, to: 1400 }, p: 0.98 },
        { text: ' pes', offsets: { from: 1500, to: 1700 }, p: 0.2 },
        { text: 'cador', offsets: { from: 1700, to: 2100 }, p: 0.9 },
        { text: ',', offsets: { from: 2100, to: 2100 }, p: 0.8 },
        { text: '[_TT_150]', offsets: { from: 3000, to: 3000 }, p: 0.9 },
      ],
    },
  ],
};

describe('palabras desde tokens de whisper', () => {
  it('une subpalabras, adjunta puntuación e ignora tokens especiales', () => {
    const segs = tokensToWords(raw);
    expect(segs[0]!.words.map((w) => w.text)).toEqual(['Imagina', 'que', 'eres', 'pescador,']);
    expect(segs[0]!.words[0]!.start).toBe(0.5);
    expect(segs[0]!.words[3]!.end).toBe(2.1);
  });
  it('marca palabras dudosas por baja probabilidad', () => {
    const segs = tokensToWords(raw);
    expect(segs[0]!.words[3]!.suspect).toBe(true);
    expect(segs[0]!.words[1]!.suspect).toBe(false);
  });
});

describe('alineación por energía', () => {
  it('mueve el inicio de una palabra al ataque real de voz', () => {
    const fs = 16000;
    const x = new Float32Array(fs * 3);
    // Silencio hasta 0.62 s, voz hasta 2.2 s
    for (let i = Math.round(0.62 * fs); i < Math.round(2.2 * fs); i++) x[i] = 0.3 * Math.sin(i / 7);
    for (let i = 0; i < x.length; i++) x[i]! += (Math.random() - 0.5) * 0.0005;
    const prof = energyProfile(x, fs, -30);
    const segs = refineWithEnergy(tokensToWords(raw), prof);
    expect(segs[0]!.words[0]!.start).toBeGreaterThanOrEqual(0.6);
    expect(segs[0]!.words[0]!.start).toBeLessThan(0.66);
  });
  it('conserva la transcripción y documenta la alineación', () => {
    const t = buildTranscript(raw, 'base-q5_1', 3, null);
    expect(t.timing).toBe('token');
    expect(t.alignment).toContain('whisper-token-offsets');
  });
});

describe('corrección con guion', () => {
  it('corrige palabras dudosas parecidas al guion y conserva el original', () => {
    const t = buildTranscript(raw, 'base', 3, null);
    t.segments[0]!.words[3]!.text = 'pescado,';
    t.segments[0]!.words[3]!.suspect = true;
    const r = alignWithScript(t, '# Título\nImagina que eres pescador, y quieres comprar manzanas.');
    expect(r.corrections).toBe(1);
    expect(r.transcript.segments[0]!.words[3]!.text).toBe('pescador,');
    expect(r.transcript.segments[0]!.words[3]!.original).toBe('pescado,');
  });
});

describe('SRT', () => {
  it('formatea tiempos', () => {
    expect(srtTime(3723.456)).toBe('01:02:03,456');
  });
  it('genera bloques numerados válidos', () => {
    const segs = tokensToWords(raw);
    const srt = toSrt(wordsToSrtCues(segs[0]!.words));
    expect(srt).toMatch(/^1\n00:00:00,500 --> 00:00:02,100\nImagina que eres pescador,\n/);
  });
});

import { alignToSpeech } from '../../src/modules/transcription/align';

describe('alineación forzada por islas de voz', () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end, confidence: 0.9, suspect: false });
  it('corrige un desplazamiento de whisper hacia el silencio inicial', () => {
    // whisper sitúa la frase 0.8 s antes; la voz real empieza en 0.8 s y hay una pausa en 2.0–3.0 s
    const words = [w('Imagina', 0, 0.5), w('que', 0.5, 0.7), w('eres', 0.7, 1.0), w('pescador.', 1.0, 1.6), w('Hoy', 2.6, 2.9), w('hablamos.', 2.9, 3.5)];
    const speech = [{ start: 0.8, end: 2.0 }, { start: 3.0, end: 3.9 }];
    const { words: out } = alignToSpeech(words, speech);
    expect(out[0]!.start).toBeCloseTo(0.8, 2);
    expect(out[3]!.end).toBeCloseTo(2.0, 2);
    expect(out[4]!.start).toBeCloseTo(3.0, 2);
    // Ninguna palabra queda dentro de una pausa
    for (const x of out) expect(x.start >= 0.8 - 1e-6 && (x.end <= 2.0 + 1e-6 || x.start >= 3.0 - 1e-6)).toBe(true);
  });
  it('permite islas sin palabras (respiraciones)', () => {
    const words = [w('Hola.', 0.1, 0.5), w('Adiós.', 2.1, 2.6)];
    const speech = [{ start: 0.1, end: 0.6 }, { start: 1.2, end: 1.4 }, { start: 2.0, end: 2.6 }];
    const { words: out, stats } = alignToSpeech(words, speech);
    expect(stats.emptyIslands).toBe(1);
    expect(out[1]!.start).toBeCloseTo(2.0, 2);
  });
});
