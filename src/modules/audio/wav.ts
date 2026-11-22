import fs from 'node:fs';

export interface PcmAudio {
  sampleRate: number;
  /** Canales como Float32 en rango [-1, 1]. */
  channels: Float32Array[];
}

/** Lee WAV PCM (16/24/32 bits enteros o float32). Sin dependencias. */
export function readWav(file: string): PcmAudio {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`No es un WAV válido: ${file}`);
  }
  let pos = 12;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let dataStart = -1;
  let dataLen = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    let size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      let format = buf.readUInt16LE(body);
      if (format === 0xfffe) format = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE
      fmt = {
        format,
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      dataStart = body;
      // FFmpeg escribe 0xFFFFFFFF si el tamaño no se conoce (streaming)
      if (size === 0xffffffff || body + size > buf.length) size = buf.length - body;
      dataLen = size;
      break;
    }
    pos = body + size + (size % 2);
  }
  if (!fmt || dataStart < 0) throw new Error(`WAV sin cabecera fmt/data: ${file}`);
  const { channels: nch, bits, format } = fmt;
  const bytes = bits / 8;
  const frames = Math.floor(dataLen / (bytes * nch));
  const channels = Array.from({ length: nch }, () => new Float32Array(frames));
  let o = dataStart;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let v: number;
      if (format === 3 && bits === 32) v = buf.readFloatLE(o);
      else if (bits === 16) v = buf.readInt16LE(o) / 32768;
      else if (bits === 24) v = buf.readIntLE(o, 3) / 8388608;
      else if (bits === 32) v = buf.readInt32LE(o) / 2147483648;
      else throw new Error(`Profundidad no soportada: ${bits} bits`);
      channels[c]![i] = v;
      o += bytes;
    }
  }
  return { sampleRate: fmt.sampleRate, channels };
}

export function toMono(a: PcmAudio): Float32Array {
  if (a.channels.length === 1) return a.channels[0]!;
  const n = a.channels[0]!.length;
  const out = new Float32Array(n);
  for (const ch of a.channels) for (let i = 0; i < n; i++) out[i]! += ch[i]! / a.channels.length;
  return out;
}

/** Escribe WAV PCM 24 bits con dither TPDF ligero. */
export function writeWav(file: string, audio: PcmAudio): void {
  const nch = audio.channels.length;
  const frames = audio.channels[0]!.length;
  const bytes = 3;
  const dataLen = frames * nch * bytes;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(nch, 22);
  buf.writeUInt32LE(audio.sampleRate, 24);
  buf.writeUInt32LE(audio.sampleRate * nch * bytes, 28);
  buf.writeUInt16LE(nch * bytes, 32);
  buf.writeUInt16LE(24, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  let o = 44;
  // PRNG determinista para que el resultado sea reproducible
  let seed = 22222;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const max = 8388607;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      const dither = (rnd() - rnd()) / max;
      let v = Math.round((audio.channels[c]![i]! + dither) * max);
      if (v > max) v = max;
      else if (v < -max - 1) v = -max - 1;
      buf.writeIntLE(v, o, 3);
      o += 3;
    }
  }
  fs.writeFileSync(file, buf);
}
