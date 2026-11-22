import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { duckingEnvelope, assembleSegments, mixFinal } from '../../src/modules/audio/process';
import { integratedLoudness, limit, samplePeakDb } from '../../src/modules/audio/dsp/dynamics';
import { spectralDenoise } from '../../src/modules/audio/dsp/denoise';
import { readWav, writeWav } from '../../src/modules/audio/wav';
import { EditSettingsSchema } from '../../src/shared/schemas';

const fs48 = 48000;
const sine = (sec: number, amp: number, f = 440) => Float32Array.from({ length: Math.round(sec * fs48) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / fs48));

describe('DSP', () => {
  it('mide sonoridad integrada coherente (seno 1 kHz a -20 dBFS ≈ -23 LUFS mono)', () => {
    const l = integratedLoudness([sine(3, 0.1, 1000)], fs48);
    expect(l).toBeGreaterThan(-24.5);
    expect(l).toBeLessThan(-21.5);
  });
  it('el limitador garantiza el techo de picos', () => {
    const x = sine(1, 1.4);
    limit([x], fs48, -1.5);
    expect(samplePeakDb([x])).toBeLessThanOrEqual(-1.45);
  });
  it('la reducción de ruido atenúa el ruido sin destruir la señal', () => {
    const n = fs48 * 2;
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
    const x = Float32Array.from({ length: n }, (_, i) => rnd() + (i > fs48 ? 0.2 * Math.sin((2 * Math.PI * 300 * i) / fs48) : 0));
    const r = spectralDenoise(x, fs48, [{ start: 0, end: 0.95 }], 10);
    expect(r.applied).toBe(true);
    const rms = (a: Float32Array, s: number, e: number) => Math.sqrt(a.slice(s, e).reduce((acc, v) => acc + v * v, 0) / (e - s));
    expect(rms(r.output, 4800, 40000)).toBeLessThan(rms(x, 4800, 40000) * 0.6); // ruido atenuado
    expect(rms(r.output, 60000, 90000)).toBeGreaterThan(rms(x, 60000, 90000) * 0.85); // voz intacta
  });
  it('el ensamblado de cortes no produce clics (fundidos en los bordes)', () => {
    const x = Float32Array.from({ length: fs48 * 2 }, () => 0.5);
    const out = assembleSegments(x, fs48, [
      { id: 'a', srcStart: 0, srcEnd: 0.5, outStart: 0, outEnd: 0.5 },
      { id: 'b', srcStart: 1, srcEnd: 1.5, outStart: 0.5, outEnd: 1 },
    ]);
    expect(out.length).toBe(fs48);
    expect(Math.abs(out[0]!)).toBeLessThan(0.01);
    expect(Math.abs(out[Math.round(0.5 * fs48) - 1]!)).toBeLessThan(0.05);
  });
});

describe('ducking y mezcla', () => {
  const settings = EditSettingsSchema.parse({}).audio;
  it('la música baja durante la voz y sube en pausas', () => {
    const voice = new Float32Array(fs48 * 4);
    voice.set(sine(1.5, 0.3, 200), 0); // voz 0-1.5 s, silencio después
    const env = duckingEnvelope(voice, fs48, -24, -16);
    const db = (v: number) => 20 * Math.log10(v);
    expect(db(env[Math.round(1.0 * fs48)]!)).toBeLessThan(-22);
    expect(db(env[Math.round(3.9 * fs48)]!)).toBeGreaterThan(-17.5);
  });
  it('la voz domina la mezcla y se respeta el techo de picos', () => {
    const voice = sine(4, 0.3, 220);
    const music = [sine(2, 0.5, 660), sine(2, 0.5, 660)];
    const r = mixFinal(voice, fs48, music, { settings, endFade: 0.5 });
    expect(r.stats.musicUsed).toBe(true);
    expect(r.stats.finalPeakDb).toBeLessThanOrEqual(settings.truePeakDb + 0.05);
    expect(Math.abs(r.stats.finalLufs - settings.targetLufs)).toBeLessThan(1.5);
  });
});

describe('WAV', () => {
  it('escribe y lee WAV de 24 bits sin pérdidas apreciables', () => {
    const f = path.join(os.tmpdir(), `cs-test-${process.pid}.wav`);
    const x = sine(0.1, 0.5);
    writeWav(f, { sampleRate: fs48, channels: [x] });
    const r = readWav(f);
    expect(r.sampleRate).toBe(fs48);
    expect(Math.abs(r.channels[0]![100]! - x[100]!)).toBeLessThan(1e-5);
    fs.unlinkSync(f);
  });
});
