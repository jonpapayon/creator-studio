import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readWav, writeWav } from '../../src/modules/audio/wav';
import { classifySfx, conformSample, importSfxLibrary, librarySample, libraryKinds, loadSfxIndex } from '../../src/modules/director/sfx-library';
import { synthSfx } from '../../src/modules/director/sfx';

const FS = 48000;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

/** Ruido con envolvente (simula una grabación), rodeado de silencio. */
function fakeSound(sec: number, padSec = 0.3, amp = 0.5, seed = 1): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const pad = Math.round(padSec * FS);
  const n = Math.round(sec * FS);
  const out = new Float32Array(n + pad * 2);
  for (let i = 0; i < n; i++) out[pad + i] = rnd() * amp * Math.sin((Math.PI * i) / n);
  return out;
}

describe('biblioteca de efectos (fase C)', () => {
  it('clasifica por nombre y carpeta, y excluye ambientes, loops y voces', () => {
    expect(classifySfx('WHOOSH_Fast_Swish_01.wav')?.kind).toBe('whoosh');
    expect(classifySfx('UI_Click_Button_Soft_03.wav')?.kind).toBe('click');
    expect(classifySfx('Impacts/IMPACT_Heavy_Hit_02.wav')?.kind).toBe('impact');
    expect(classifySfx('UI Notification Chime 1.wav')?.kind).toBe('notify');
    expect(classifySfx('UI_Error_Denied.wav')?.kind).toBe('error');
    expect(classifySfx('Riser_Tension_Build_Up_04.wav')?.kind).toBe('rise');
    expect(classifySfx('mis-efectos/whoosh/aire.wav')).toEqual({ kind: 'whoosh', strong: false });
    expect(classifySfx('AMB_Forest_Birds_Loop.wav')).toBeNull();
    expect(classifySfx('Whoosh/Wind_Loop_Strong.wav')).toBeNull();
    expect(classifySfx('Music_Stinger_Hit.wav')).toBeNull();
    expect(classifySfx('Footsteps_Concrete.wav')).toBeNull();
    // Nombres reales del paquete Sonniss GDC 2026 (parte 9)
    expect(classifySfx('UI Interaction Elements/Accept Boing Crunch.wav')?.kind).toBe('notify');
    expect(classifySfx('UI Interaction Elements/Ting Coins.wav')?.kind).toBe('notify');
    expect(classifySfx('System & UI Feedback Elements/Interface Deny Low Fat Dark.wav')?.kind).toBe('error');
    expect(classifySfx('Interface & Infographics/Interface Percussion Snap.wav')?.kind).toBe('click');
    expect(classifySfx('Ultra Transitions & Impacts/Woosh Sweep Slide Infographics Basic.wav')?.kind).toBe('whoosh');
    expect(classifySfx('DSGNBass_Bass Drop & Downer Fast 16_344 Audio_Bass Drops & Downers.wav')?.kind).toBe('impact');
    expect(classifySfx('TRNMisc_Pass By Train 41_SNDBTS_PB-TTC2.wav')).toBeNull();
    expect(classifySfx('WOODImpt_Hit Blood Spill Splat Wood Impact_ESM_TDG.wav')).toBeNull();
    expect(classifySfx('FGHTImpt_4 x Punch, Body 02_344 Audio_Cinematic Fight Vol 1.wav')).toBeNull();
    expect(classifySfx('ICEFric_Dry Ice Squeak Metal Animal Mouse Imitation Short 07_ESM_HDGM.wav')).toBeNull();
  });

  it('recorta silencio, limita duración e iguala la energía al efecto sintetizado', () => {
    const y = conformSample(fakeSound(0.5, 0.4, 0.9), 'whoosh', 1.6);
    expect(y.length).toBeLessThan(0.55 * FS);
    expect(Math.abs(y[0]!)).toBeLessThan(0.01);
    expect(Math.max(...y.map(Math.abs))).toBeLessThanOrEqual(0.8901);
    const ref = rms(synthSfx('whoosh', FS));
    expect(rms(y) / ref).toBeGreaterThan(0.5);
    expect(rms(y) / ref).toBeLessThanOrEqual(1.01);
    // Más largo que el máximo del tipo: se corta con fundido
    expect(conformSample(fakeSound(3, 0), 'click', 0.5).length).toBe(0.5 * FS);
  });

  it('importa a una carpeta, una muestra por serie, y elige por semilla de forma estable', async () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-sfx-src-'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-sfx-lib-'));
    const put = (rel: string, x: Float32Array) => {
      fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true });
      writeWav(path.join(src, rel), { sampleRate: 44100, channels: [x, x] });
    };
    put('Whooshes/WHOOSH_Fast_Swish_01.wav', fakeSound(0.6, 0.2, 0.5, 1));
    put('Whooshes/WHOOSH_Fast_Swish_02.wav', fakeSound(0.6, 0.2, 0.5, 2)); // misma serie: se omite
    put('Whooshes/WHOOSH_Airy_Soft.wav', fakeSound(0.9, 0.2, 0.3, 3));
    put('UI/UI_Click_Button_Soft.wav', fakeSound(0.05, 0.1, 0.6, 4));
    put('UI/UI_Notification_Chime.wav', fakeSound(0.4, 0.1, 0.4, 5));
    put('Ambience/AMB_Forest_Loop.wav', fakeSound(2, 0, 0.2, 6));
    put('Whooshes/WHOOSH_Very_Long_Take.wav', fakeSound(9, 0, 0.3, 7)); // demasiado largo para un whoosh
    const index = await importSfxLibrary({ from: src, dir, perKind: 5 });
    const kinds = index.items.map((x) => x.kind).sort();
    expect(kinds).toEqual(['click', 'notify', 'whoosh', 'whoosh']);
    expect(index.items.some((x) => /Very_Long|Forest/.test(x.source))).toBe(false);
    expect(index.items.filter((x) => /Fast_Swish/.test(x.source))).toHaveLength(1);
    for (const it of index.items) {
      const a = readWav(path.join(dir, it.file));
      expect(a.sampleRate).toBe(48000);
      expect(a.channels).toHaveLength(1);
    }
    expect([...libraryKinds(dir)].sort()).toEqual(['click', 'notify', 'whoosh']);
    expect(loadSfxIndex(dir)?.license).toContain('Sonniss');
    const a = librarySample('whoosh', 'proyecto:s1:cue:0', dir)!;
    expect(librarySample('whoosh', 'proyecto:s1:cue:0', dir)).toBe(a);
    const picks = new Set(Array.from({ length: 12 }, (_, i) => librarySample('whoosh', `p:s${i}:enter`, dir)));
    expect(picks.size).toBe(2);
    expect(librarySample('impact', 'x', dir)).toBeNull();
    // --dry no escribe nada
    const dry = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-sfx-dry-'));
    const d = await importSfxLibrary({ from: src, dir: dry, dryRun: true });
    expect(d.items.length).toBe(4);
    expect(fs.readdirSync(dry)).toEqual([]);
  });
});
