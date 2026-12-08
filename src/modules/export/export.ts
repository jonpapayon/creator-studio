import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from '../../shared/exec';
import { PATHS } from '../../shared/paths';
import type { Credit, Edl } from '../../shared/schemas';
import { toSrt } from '../transcription/srt';
import { PROVIDER_HOME, PROVIDER_LABEL } from '../stock/factory';

/** Une el video renderizado (sin audio) con la mezcla final: AAC 48 kHz, +faststart para redes. */
export async function muxFinal(videoFile: string, audioWav: string, outFile: string, durationSec: number): Promise<void> {
  await ffmpeg([
    '-i', videoFile,
    '-i', audioWav,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-t', durationSec.toFixed(3),
    '-movflags', '+faststart',
    outFile,
  ]);
}

export function edlToSrt(edl: Edl): string {
  return toSrt(edl.subtitles.cues.map((c) => ({ start: c.start, end: c.end, text: c.lines.map((l) => l.map((w) => w.text).join(' ')).join('\n') })));
}

export function creditsText(projectName: string, credits: Credit[]): string {
  const lines = [`CRÉDITOS — ${projectName}`, ''];
  const stock = credits.filter((c) => c.kind !== 'music');
  if (stock.length) {
    for (const prov of [...new Set(stock.map((c) => c.provider))]) {
      lines.push(`Recursos visuales (${PROVIDER_LABEL[prov] ?? prov} — ${PROVIDER_HOME[prov] ?? ''}):`);
      for (const c of stock.filter((x) => x.provider === prov))
        lines.push(c.attribution ? `- ${c.attribution} Fuente: ${c.sourceUrl}` : `- ${c.kind === 'video' ? 'Video' : 'Foto'} por ${c.author} vía ${PROVIDER_LABEL[prov] ?? prov}${c.authorUrl ? ` (${c.authorUrl})` : ''}: ${c.sourceUrl}  [${c.license}]`);
    }
    lines.push('');
  }
  const music = credits.filter((c) => c.kind === 'music');
  if (music.length) {
    lines.push('Música:');
    for (const c of music) lines.push(`- ${c.author} — ${c.sourceUrl} [${c.license}]`);
    lines.push('');
  }
  if (!stock.length && !music.length) lines.push('Este video no utiliza recursos de terceros.');
  return lines.join('\n');
}

/** Copia los entregables a exports/<proyecto>/ (los originales nunca se tocan). */
export function writeExports(params: {
  projectId: string;
  projectName: string;
  finalMp4: string;
  edl: Edl;
  description: string;
  credits: Credit[];
  verifyReport: unknown;
}): { dir: string; video: string } {
  const dir = path.join(PATHS.exports, params.projectId);
  fs.mkdirSync(dir, { recursive: true });
  const base = params.projectId;
  const video = path.join(dir, `${base}.mp4`);
  fs.copyFileSync(params.finalMp4, video);
  fs.writeFileSync(path.join(dir, `${base}.srt`), edlToSrt(params.edl));
  fs.writeFileSync(path.join(dir, 'descripcion.txt'), params.description + '\n');
  fs.writeFileSync(path.join(dir, 'creditos.txt'), creditsText(params.projectName, params.credits) + '\n');
  fs.writeFileSync(path.join(dir, 'creditos.json'), JSON.stringify(params.credits, null, 2));
  fs.writeFileSync(path.join(dir, 'verificacion.json'), JSON.stringify(params.verifyReport, null, 2));
  return { dir, video };
}
