import fs from 'node:fs';
import type { ProjectPaths } from '../../shared/paths';
import type { EditSettings, Transcript, Word } from '../../shared/schemas';
import type { SilenceAnalysis } from '../analysis/silence';
import { readJson } from '../projects/store';
import { analyzeTranscript, type EditorialAnalysis } from './analyze';
import { planCuts, remapWords, type CutPlan } from './cuts';

export interface PreparedEdit {
  transcript: Transcript | null;
  sourceWords: Word[];
  cuts: CutPlan;
  words: Word[];
  analysis: EditorialAnalysis;
  mezzanine: { width: number; height: number; durationSec: number; hasAudio: boolean };
}

/**
 * Paso determinista compartido por las etapas de stock y plan editorial:
 * transcripción + silencios → jump cuts → palabras en la línea de tiempo final → análisis.
 */
export function prepareEdit(p: ProjectPaths, settings: EditSettings): PreparedEdit {
  const mezzanine = readJson<PreparedEdit['mezzanine']>(`${p.analysis}/mezzanine.json`);
  const silences = readJson<SilenceAnalysis>(p.silences);
  const transcript = fs.existsSync(p.transcriptFinal) ? readJson<Transcript>(p.transcriptFinal) : null;
  const sourceWords = transcript ? transcript.segments.flatMap((s) => s.words) : [];
  const cuts = planCuts({
    words: sourceWords,
    silences: silences.silences,
    speech: silences.speech,
    duration: mezzanine.durationSec,
    fps: settings.output.fps,
    settings: settings.cuts,
  });
  const words = remapWords(sourceWords, cuts.segments);
  return { transcript, sourceWords, cuts, words, analysis: analyzeTranscript(words), mezzanine };
}
