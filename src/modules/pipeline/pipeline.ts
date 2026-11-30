import fs from 'node:fs';
import path from 'node:path';
import { loadBrand } from '../../shared/brand-loader';
import { ENV } from '../../shared/env';
import { bus, createStageContext, type StageContext } from '../../shared/events';
import { createLogger, type Logger } from '../../shared/logger';
import { projectPaths, PATHS, type ProjectPaths } from '../../shared/paths';
import { EdlSchema, STAGES, TranscriptSchema, type Edl, type Project, type StageName, type Transcript } from '../../shared/schemas';
import { analyzeFaces, type FaceAnalysis } from '../analysis/faces';
import { analyzeSilences, energyProfile, type SilenceAnalysis } from '../analysis/silence';
import { chooseTrack, decodeTrack, loadMusicLibrary, trackCredit } from '../audio/music';
import { mixFinal, processVoice } from '../audio/process';
import { readWav, toMono, writeWav } from '../audio/wav';
import { brollCandidates } from '../editorial/analyze';
import { buildDescription } from '../editorial/description';
import { planEdit } from '../editorial/planner';
import { prepareEdit } from '../editorial/prepare';
import { muxFinal, writeExports } from '../export/export';
import { verifyOutput } from '../export/verify';
import { ingest } from '../ingestion/ingest';
import { loadProject, projectDir, readJson, saveProject, setStage, updateProject, writeJson } from '../projects/store';
import { renderVideo } from '../rendering/remotion-render';
import { planStock, recordUsage, type StockPlan } from '../stock/engine';
import { createStockProvider } from '../stock/factory';
import type { StockProvider } from '../stock/provider';
import { alignWithScript } from '../transcription/script-align';
import { toSrt, wordsToSrtCues } from '../transcription/srt';
import { assertWhisperReady, buildPrompt, detectLanguage, runWhisper } from '../transcription/whisper';
import { buildTranscript } from '../transcription/words';

interface StageEnv {
  project: Project;
  p: ProjectPaths;
  ctx: StageContext;
  log: Logger;
  deps: PipelineDeps;
}

export interface PipelineDeps {
  stockProvider?: StockProvider;
  /** Permite pistas marcadas testOnly (pruebas automáticas). */
  allowTestMusic?: boolean;
  musicDir?: string;
}

type StageFn = (env: StageEnv) => Promise<{ warnings?: string[]; message?: string; skipped?: boolean }>;

/* ------------------------------------------------------------------ */

const importStage: StageFn = async ({ project, p, ctx }) => {
  const files = project.sources.map((s) => s.originalPath);
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`No se encuentra el archivo original: ${f}`);
  const r = await ingest(files, p, ctx, { fps: project.settings.output.fps });
  writeJson(path.join(p.analysis, 'mezzanine.json'), r.mezzanine);
  updateProject(project.id, (pr) => {
    pr.sources = r.sources;
  });
  return { warnings: r.warnings, message: `${r.sources.length} toma(s), ${r.mezzanine.durationSec.toFixed(1)} s` };
};

const analysisStage: StageFn = async ({ project, p, ctx }) => {
  const warnings: string[] = [];
  ctx.progress(0.05, 'Detectando silencios y nivel de voz');
  const { analysis } = analyzeSilences(p.analysisWav, project.settings.cuts.silenceThresholdDb);
  writeJson(p.silences, analysis);
  ctx.progress(0.2, 'Detectando rostro y encuadre');
  const faces = await analyzeFaces(p.proxy, (f) => ctx.progress(0.2 + 0.8 * f, 'Detectando rostro y encuadre'));
  if (faces.note) {
    warnings.push(faces.note);
    ctx.warn(faces.note);
  }
  writeJson(p.faces, faces);
  return { warnings, message: `voz ${analysis.speechLevelDb} dB, ruido ${analysis.noiseFloorDb} dB, ${analysis.silences.length} pausas, rostro en ${(faces.coverage * 100).toFixed(0)}% de muestras` };
};

const transcriptionStage: StageFn = async ({ project, p, ctx, log }) => {
  const mezz = readJson<{ hasAudio: boolean; durationSec: number }>(path.join(p.analysis, 'mezzanine.json'));
  fs.mkdirSync(p.transcript, { recursive: true });
  if (!mezz.hasAudio) {
    const empty: Transcript = { language: 'none', model: 'none', durationSec: mezz.durationSec, timing: 'segment', alignment: [], segments: [], suspectCount: 0, scriptCorrections: 0 };
    writeJson(p.transcriptFinal, empty);
    writeJson(p.transcriptRaw, empty);
    ctx.warn('El video no tiene audio: se omite la transcripción (sin subtítulos).');
    return { skipped: true, warnings: ['Sin audio: no hay transcripción'] };
  }
  const model = project.settings.whisper.model ?? ENV.whisperModel;
  assertWhisperReady(model);
  const warnings: string[] = [];
  ctx.progress(0.01, 'Detectando idioma');
  const lang = await detectLanguage(p.analysisWav, model);
  if (lang) {
    ctx.info(`Idioma detectado: ${lang.language} (p=${lang.probability.toFixed(2)})`);
    if (lang.language !== project.settings.whisper.language && lang.probability > 0.6) {
      const w = `Idioma detectado "${lang.language}" distinto del configurado "${project.settings.whisper.language}". Se transcribe en "${project.settings.whisper.language}".`;
      warnings.push(w);
      ctx.warn(w);
    }
  }
  const raw = await runWhisper({
    wav: p.analysisWav,
    outBase: p.whisperRaw.replace(/\.json$/, ''),
    model,
    language: project.settings.whisper.language,
    prompt: buildPrompt(project.script?.text ?? null),
    onProgress: (f) => ctx.progress(0.05 + 0.9 * f, `Transcribiendo con whisper.cpp (${model})`),
  });
  const silences = readJson<SilenceAnalysis>(p.silences);
  void silences;
  const audio = readWav(p.analysisWav);
  const profile = energyProfile(toMono(audio), audio.sampleRate, project.settings.cuts.silenceThresholdDb);
  const transcript = buildTranscript(raw, model, mezz.durationSec, profile);
  writeJson(p.transcriptRaw, transcript); // original para auditoría (antes de correcciones)
  let final = TranscriptSchema.parse(structuredClone(transcript));
  if (project.script?.text) {
    const nWords = final.segments.reduce((a, s) => a + s.words.length, 0);
    if (nWords * project.script.text.split(/\s+/).length > 30_000_000) {
      warnings.push('Guion demasiado largo para alinear; se usa solo la transcripción.');
    } else {
      const r = alignWithScript(final, project.script.text);
      final = r.transcript;
      ctx.info(`Guion: ${r.corrections} correcciones de reconocimiento, ${r.formatted} de acentos/puntuación, cobertura ${(r.coverage * 100).toFixed(0)}%`);
      if (r.coverage < 0.4) warnings.push('La narración difiere bastante del guion; se priorizó la transcripción.');
    }
  }
  writeJson(p.transcriptFinal, final);
  const words = final.segments.flatMap((s) => s.words);
  fs.writeFileSync(p.srtSource, toSrt(wordsToSrtCues(words)));
  if (final.suspectCount > 0) warnings.push(`${final.suspectCount} palabra(s) con baja confianza marcadas para revisión (transcript.json → suspect).`);
  log.info(`Transcripción: ${words.length} palabras, ${final.suspectCount} dudosas`);
  return { warnings, message: `${words.length} palabras, idioma ${raw.result.language}` };
};

const stockStage: StageFn = async ({ project, p, ctx, deps }) => {
  const prep = prepareEdit(p, project.settings);
  writeJson(p.analysisReport, {
    summary: prep.analysis.summary,
    topics: prep.analysis.topics,
    cuts: { removed: prep.cuts.removed, outputDuration: prep.cuts.outputDuration },
    moments: prep.analysis.moments.map((m) => ({ index: m.index, start: m.sentence.start, end: m.sentence.end, text: m.sentence.text, tags: m.tags, score: m.score, reasons: m.reasons, concepts: m.concepts.map((c) => c.concept.id), numbers: m.numbers.map((n) => n.display) })),
  });
  if (!project.settings.broll.enabled) {
    writeJson(p.stockPlan, { provider: 'none', online: false, entries: [], limitations: ['B-roll desactivado'] } satisfies StockPlan);
    return { skipped: true, message: 'B-roll desactivado en la configuración' };
  }
  const brand = loadBrand(project.settings.brand);
  const provider = deps.stockProvider ?? createStockProvider();
  const maxConcepts = Math.min(12, Math.max(2, Math.ceil(prep.cuts.outputDuration / 6)));
  const plan = await planStock({
    candidates: brollCandidates(prep.analysis),
    provider,
    maxConcepts,
    minDuration: project.settings.broll.minDuration,
    blocklist: brand.stockBlocklist,
    output: { width: project.settings.output.width, height: project.settings.output.height },
    preferVideo: project.settings.broll.preferVideo,
    ctx,
    projectId: project.id,
  });
  writeJson(p.stockPlan, plan);
  updateProject(project.id, (pr) => {
    pr.stock.limitations = plan.limitations;
  });
  const found = plan.entries.filter((e) => e.asset).length;
  return { warnings: plan.limitations, message: `${found}/${plan.entries.length} conceptos con recurso pertinente` };
};

const editorialStage: StageFn = async ({ project, p, ctx, deps }) => {
  const prep = prepareEdit(p, project.settings);
  const faces = readJson<FaceAnalysis>(p.faces);
  const stock = fs.existsSync(p.stockPlan) ? readJson<StockPlan>(p.stockPlan) : null;
  // Recursos de stock: enlace duro desde la caché (sin duplicar espacio en disco)
  const stockFiles: Record<string, string> = {};
  fs.mkdirSync(p.stock, { recursive: true });
  for (const e of stock?.entries ?? []) {
    if (!e.asset || !fs.existsSync(e.asset.localPath)) continue;
    const dest = path.join(p.stock, path.basename(e.asset.localPath));
    if (!fs.existsSync(dest)) {
      try {
        fs.linkSync(e.asset.localPath, dest);
      } catch {
        fs.copyFileSync(e.asset.localPath, dest);
      }
    }
    stockFiles[e.asset.localPath] = path.relative(p.dir, dest);
  }
  // Música
  const warnings: string[] = [];
  let music: { trackId: string; file: string; credit: ReturnType<typeof trackCredit> } | null = null;
  if (project.settings.audio.music) {
    const lib = loadMusicLibrary(deps.musicDir);
    lib.problems.forEach((m) => ctx.info(m));
    const t = chooseTrack(lib.tracks, project.id, project.settings.audio.musicTrack, deps.allowTestMusic);
    if (t) music = { trackId: t.id, file: t.file, credit: trackCredit(t) };
    else warnings.push('Sin música con licencia en la biblioteca: el video se exporta solo con voz.');
  }
  const edl = planEdit({
    projectId: project.id,
    settings: project.settings,
    brand: project.settings.brand,
    mezzanine: { file: path.relative(p.dir, p.mezzanine), width: prep.mezzanine.width, height: prep.mezzanine.height, durationSec: prep.mezzanine.durationSec },
    faces,
    cuts: prep.cuts,
    words: prep.words,
    analysis: prep.analysis,
    stock,
    stockFiles,
    music,
  });
  EdlSchema.parse(edl);
  writeJson(p.edl, edl);
  ctx.progress(1, 'Plan editorial generado');
  const removedSec = prep.mezzanine.durationSec - edl.output.durationSec;
  return {
    warnings,
    message: `${edl.output.durationSec.toFixed(1)} s finales (−${removedSec.toFixed(1)} s de pausas/repeticiones), ${edl.camera.length} movimientos de cámara, ${edl.broll.length} B-roll, ${edl.graphics.length} gráficos, ${edl.subtitles.cues.length} subtítulos`,
  };
};

const compositionStage: StageFn = async ({ project, p, ctx, deps }) => {
  const edl = EdlSchema.parse(readJson<Edl>(p.edl));
  // Validar que todos los medios referenciados existen
  for (const f of [edl.source.file, ...edl.broll.map((b) => b.file)]) {
    if (!fs.existsSync(path.join(p.dir, f))) throw new Error(`Falta un recurso de la composición: ${f}`);
  }
  fs.mkdirSync(p.audio, { recursive: true });
  ctx.progress(0.05, 'Procesando voz (ruido, EQ, compresión)');
  const src = readWav(p.sourceWav);
  const fs48 = src.sampleRate;
  const silences = readJson<SilenceAnalysis>(p.silences);
  const { voice, stats } = processVoice(toMono(src), fs48, { segments: edl.audio.segments, silences: silences.silences, settings: project.settings.audio, crossfadeMs: edl.audio.crossfadeMs });
  writeWav(p.voiceWav, { sampleRate: fs48, channels: [voice] });
  ctx.progress(0.55, 'Mezclando música y voz');
  let musicPcm: Float32Array[] | null = null;
  if (edl.audio.music) {
    const lib = loadMusicLibrary(deps.musicDir);
    const t = lib.tracks.find((x) => x.id === edl.audio.music!.trackId);
    if (t) musicPcm = await decodeTrack(t, path.join(p.audio, 'music-48k.wav'), deps.musicDir);
  }
  const endFade = edl.transitions.find((t) => t.reason.startsWith('Cierre'))?.duration ?? 0;
  const mix = mixFinal(voice, fs48, musicPcm, { settings: project.settings.audio, endFade });
  // Igualar exactamente la duración del video
  const frames = Math.round(edl.output.durationSec * fs48);
  const channels = mix.channels.map((c) => (c.length >= frames ? c.subarray(0, frames) : Float32Array.from({ length: frames }, (_, i) => c[i] ?? 0)));
  writeWav(p.finalWav, { sampleRate: fs48, channels });
  writeJson(path.join(p.audio, 'audio-report.json'), { voice: stats, mix: mix.stats });
  ctx.progress(1, 'Audio listo');
  return { message: `voz ${stats.inputLufs}→${stats.outputLufs} LUFS${stats.denoised ? ' (ruido reducido)' : ''}; mezcla ${mix.stats.finalLufs} LUFS, pico ${mix.stats.finalPeakDb} dBFS${mix.stats.musicUsed ? ', con música' : ''}` };
};

const renderStage: StageFn = async ({ project, p, ctx, log }) => {
  const edl = EdlSchema.parse(readJson<Edl>(p.edl));
  fs.mkdirSync(p.render, { recursive: true });
  const r = await renderVideo({ edl, brand: loadBrand(project.settings.brand), projectDir: p.dir, outFile: p.renderVideo, profile: project.settings.output.profile, ctx, log });
  return { message: `${edl.output.durationInFrames} frames en ${r.seconds}s (${r.plan.profile}, concurrencia ${r.plan.concurrency}, ${r.attempts} intento(s))` };
};

const exportStage: StageFn = async ({ project, p, ctx }) => {
  const edl = EdlSchema.parse(readJson<Edl>(p.edl));
  ctx.progress(0.1, 'Uniendo video y audio');
  await muxFinal(p.renderVideo, p.finalWav, p.renderMuxed, edl.output.durationSec);
  ctx.progress(0.3, 'Verificando el MP4 (resolución, FPS, códecs, integridad)');
  const scale = project.settings.output.profile === 'preview' ? 0.5 : 1;
  const report = await verifyOutput(p.renderMuxed, {
    width: Math.round(edl.output.width * scale),
    height: Math.round(edl.output.height * scale),
    fps: edl.output.fps,
    durationSec: edl.output.durationSec,
    requireAudio: true,
  });
  if (!report.ok) throw new Error(`Verificación fallida: ${report.checks.filter((c) => !c.ok).map((c) => `${c.name} (${c.detail})`).join('; ')}`);
  ctx.progress(0.9, 'Escribiendo entregables');
  const prep = prepareEdit(p, project.settings);
  const brand = loadBrand(project.settings.brand);
  const description = buildDescription(prep.analysis, edl.credits, brand.name, brand.tagline);
  const out = writeExports({ projectId: project.id, projectName: project.name, finalMp4: p.renderMuxed, edl, description, credits: edl.credits, verifyReport: report });
  recordUsage(project.id, edl.broll.map((b) => {
    const c = edl.credits.find((x) => b.file.includes(`-${x.assetId}-`));
    return { provider: c?.provider ?? ENV.stockProvider, assetId: c?.assetId ?? b.file, concept: b.concept };
  }));
  updateProject(project.id, (pr) => {
    pr.credits = edl.credits;
    pr.stock.used = edl.broll.length;
    pr.result = {
      file: out.video,
      exportDir: out.dir,
      durationSec: report.info.durationSec,
      width: report.info.width,
      height: report.info.height,
      fps: report.info.fps,
      sizeBytes: report.info.sizeBytes,
      finishedAt: new Date().toISOString(),
    };
  });
  return { message: `${out.video} (${(report.info.sizeBytes / 1024 / 1024).toFixed(1)} MB)` };
};

const STAGE_FNS: Record<StageName, StageFn> = {
  import: importStage,
  analysis: analysisStage,
  transcription: transcriptionStage,
  stock: stockStage,
  editorial: editorialStage,
  composition: compositionStage,
  render: renderStage,
  export: exportStage,
};

/** Salidas mínimas de cada etapa: si faltan, la etapa se repite aunque figure como hecha. */
function stageOutputsExist(stage: StageName, p: ProjectPaths): boolean {
  const req: Record<StageName, string[]> = {
    import: [p.mezzanine, p.analysisWav, p.sourceWav, p.proxy, path.join(p.analysis, 'mezzanine.json')],
    analysis: [p.silences, p.faces],
    transcription: [p.transcriptFinal],
    stock: [p.stockPlan],
    editorial: [p.edl],
    composition: [p.finalWav],
    render: [p.renderVideo],
    export: [p.renderMuxed],
  };
  return req[stage].every((f) => fs.existsSync(f));
}

export interface RunOptions {
  /** Repite desde esta etapa (incluida) aunque ya estuviera hecha. */
  fromStage?: StageName;
  deps?: PipelineDeps;
  signal?: AbortSignal;
}

/**
 * Ejecuta el flujo IMPORTAR → ANALIZAR → TRANSCRIBIR → BUSCAR RECURSOS → EDITAR →
 * COMPONER → RENDERIZAR → EXPORTAR. Cada etapa persiste su estado; si el proceso se
 * interrumpe, se reanuda desde la primera etapa incompleta.
 */
export async function runPipeline(projectId: string, opts: RunOptions = {}): Promise<Project> {
  const dir = projectDir(projectId);
  const p = projectPaths(dir);
  const log = createLogger(`proyecto:${projectId}`, path.join(p.logs, 'pipeline.jsonl'));
  let project = loadProject(projectId);
  project.status = 'processing';
  project.error = null;
  saveProject(project);
  const fromIdx = opts.fromStage ? STAGES.indexOf(opts.fromStage) : -1;
  if (fromIdx >= 0) {
    for (const s of STAGES.slice(fromIdx)) setStage(projectId, s, { status: 'pending', message: undefined, warnings: [] });
    if (fromIdx <= STAGES.indexOf('export')) updateProject(projectId, (pr) => (pr.result = null));
  }
  for (const stage of STAGES) {
    if (opts.signal?.aborted) throw new Error('Proceso cancelado');
    project = loadProject(projectId);
    const st = project.stages[stage];
    if (st?.status === 'done' || st?.status === 'skipped') {
      if (stageOutputsExist(stage, p)) {
        bus.emitEvent({ type: 'stage-done', projectId, stage, at: new Date().toISOString(), skipped: true });
        continue;
      }
    }
    const warnings: string[] = [];
    const ctx = createStageContext(projectId, stage, (m) => warnings.push(m));
    setStage(projectId, stage, { status: 'running', startedAt: new Date().toISOString(), message: undefined, warnings: [] });
    bus.emitEvent({ type: 'stage-start', projectId, stage, at: new Date().toISOString() });
    log.info(`▶ ${stage}`);
    try {
      const r = await STAGE_FNS[stage]({ project, p, ctx, log, deps: opts.deps ?? {} });
      const all = [...new Set([...warnings, ...(r.warnings ?? [])])];
      setStage(projectId, stage, { status: r.skipped ? 'skipped' : 'done', finishedAt: new Date().toISOString(), message: r.message, warnings: all });
      bus.emitEvent({ type: 'stage-done', projectId, stage, at: new Date().toISOString() });
      log.info(`✔ ${stage}: ${r.message ?? ''}`);
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      log.error(`✖ ${stage}: ${msg}`);
      log.debug("stack", (e as Error).stack);
      setStage(projectId, stage, { status: 'failed', finishedAt: new Date().toISOString(), message: msg, warnings });
      updateProject(projectId, (pr) => {
        pr.status = 'failed';
        pr.error = `${stage}: ${msg}`;
      });
      bus.emitEvent({ type: 'stage-error', projectId, stage, error: msg });
      bus.emitEvent({ type: 'project-failed', projectId, error: msg });
      throw e;
    }
  }
  project = updateProject(projectId, (pr) => {
    pr.status = 'done';
  });
  bus.emitEvent({ type: 'project-done', projectId, file: project.result?.file ?? '' });
  return project;
}

export { PATHS };
