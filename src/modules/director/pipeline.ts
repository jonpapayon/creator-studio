import fs from 'node:fs';
import path from 'node:path';
import type { StageContext } from '../../shared/events';
import { createLogger } from '../../shared/logger';
import { checkQuality } from '../../shared/quality';
import { StoryboardSchema, VideoRequestSchema, type Storyboard, type VideoRequest } from '../../shared/storyboard';
import { writeWav } from '../audio/wav';
import { creditsText } from '../export/export';
import { readJson, slugify, writeJson } from '../projects/store';
import { directorPaths } from './store';
import { imageSize, resolveAssets, type SceneAsset } from './assets';
import { LEAD_IN, SCENE_GAP, TAIL } from './creative/budget';
import { LLMCreativeDirector, type CreativeBrief, type CreativeDirector } from './creative/director';
import { OfflineCreative } from './creative/offline';
import { LLMScriptGenerator, type Script, type ScriptGenerator } from './creative/script';
import { LLMStoryboardGenerator, type StoryboardGenerator } from './creative/storyboard';
import { extractNarration, verbatimScript } from './creative/verbatim';
import { ClaudeLLM, hasAnthropicCredentials } from './llm';
import { renderDirectorVideo } from './renderer';
import { addAt, SFX_TRIM, sfxLead, synthSfx } from './sfx';
import { sceneCues } from '../../shared/cues';
import { syncWords } from './subtitles';
import { buildTimeline, type BuiltTimeline, type SceneAudio } from './timeline';
import { createVoiceProvider, type VoiceProvider } from './voice';

/**
 * AI Video Director — orquestación:
 *   prompt → Creative Director → Script Generator → Storyboard Generator (Zod)
 *          → Asset Manager → Voice Generator → Subtitle Synchronizer → línea de tiempo
 *          → Motion Graphics Engine (Remotion) → Video Renderer → MP4 verificado
 *
 * Cada etapa escribe su artefacto en projects/director/<id>/. Una etapa cuyo artefacto ya existe
 * no se repite: un trabajo interrumpido se reanuda donde quedó y un storyboard editado se
 * re-renderiza sin volver a llamar a la IA.
 */
export interface CreativeStack {
  name: string;
  director: CreativeDirector;
  script: ScriptGenerator;
  storyboard: StoryboardGenerator;
}

export function createCreativeStack(provider = process.env.DIRECTOR_LLM?.trim() || 'auto'): CreativeStack {
  if (provider === 'offline' || (provider === 'auto' && !hasAnthropicCredentials())) {
    const o = new OfflineCreative();
    return { name: 'offline', director: o, script: o, storyboard: o };
  }
  const llm = new ClaudeLLM();
  return { name: llm.name, director: new LLMCreativeDirector(llm), script: new LLMScriptGenerator(llm), storyboard: new LLMStoryboardGenerator(llm) };
}

export interface DirectorResult {
  id: string;
  file: string;
  srt: string;
  durationSec: number;
  storyboard: Storyboard;
  warnings: string[];
  ok: boolean;
  segments: { total: number; rendered: number };
}

/** Ejecuta (o reanuda) un proyecto creado con createDirectorProject. */
export async function runDirector(opts: {
  id: string;
  creative?: CreativeStack;
  voice?: VoiceProvider;
  onProgress?: (fraction: number, detail: string) => void;
  onInfo?: (m: string) => void;
}): Promise<DirectorResult> {
  const warnings: string[] = [];
  const progress = opts.onProgress ?? (() => {});
  const info = opts.onInfo ?? (() => {});
  const id = opts.id;
  const p = directorPaths(id);
  const request: VideoRequest = VideoRequestSchema.parse(readJson(p.request));
  const log = createLogger(`director:${id}`, p.log);
  const warn = (m: string) => {
    warnings.push(m);
    log.warn(m);
    info(`⚠ ${m}`);
  };

  let storyboard: Storyboard;
  if (fs.existsSync(p.storyboard)) {
    storyboard = StoryboardSchema.parse(readJson(p.storyboard));
    info('Storyboard existente: se reutiliza (sin llamar a la IA)');
  } else {
    const creative = opts.creative ?? createCreativeStack();
    if (creative.name === 'offline') warn(hasAnthropicCredentials() ? 'Modo offline: generador local por reglas (calidad reducida).' : 'Sin credenciales de Anthropic: se usa el generador local por reglas (calidad reducida).');
    info(`Proveedor creativo: ${creative.name}`);
    progress(0.02, 'Creative Director: brief');
    const brief: CreativeBrief = fs.existsSync(p.brief) ? readJson<CreativeBrief>(p.brief) : await creative.director.brief(request);
    writeJson(p.brief, brief);
    progress(0.08, 'Script Generator: guion');
    // Guion literal: el prompt trae la narración («Narración: "…"») → se usa tal cual, sin reescribirla
    const blocks = extractNarration(request.prompt);
    const literal = request.verbatim || blocks.length >= 3;
    if (request.verbatim && blocks.length === 0) warn('Guion literal pedido, pero el prompt no trae bloques «Narración: "…"»: se escribe un guion nuevo.');
    let script: Script;
    if (fs.existsSync(p.script)) script = readJson<Script>(p.script);
    else if (literal && blocks.length > 0) {
      script = verbatimScript(blocks, { split: true });
      info(`Guion literal: ${blocks.length} bloques de narración del prompt → ${script.beats.length} escenas`);
    } else script = await creative.script.script(request, brief);
    const verbatimRequest = literal && blocks.length > 0 ? { ...request, verbatim: true } : request;
    writeJson(p.script, script);
    progress(0.15, 'Storyboard Generator: escenas');
    storyboard = await creative.storyboard.storyboard(verbatimRequest, brief, script);
    if (verbatimRequest.verbatim && storyboard.scenes.length !== script.beats.length) {
      warn(`El storyboard tiene ${storyboard.scenes.length} escenas para ${script.beats.length} frases del guion literal: revisa la narración en el editor.`);
    } else if (verbatimRequest.verbatim) {
      // La narración aprobada no se toca (ni siquiera la corrección ortográfica final)
      storyboard = { ...storyboard, scenes: storyboard.scenes.map((s, i) => ({ ...s, narration: script.beats[i]?.narration ?? s.narration })) };
    }
    writeJson(p.storyboard, storyboard);
    info(`Storyboard: ${storyboard.scenes.length} escenas — ${storyboard.scenes.map((s) => s.composition).join(', ')}`);
  }

  const { built, track, assets, speed } = await prepareTimeline({ id, request, storyboard, voice: opts.voice, progress, info, warn, log });
  const fs48 = 48000;

  // Control de calidad antes de renderizar (no bloquea: puntúa y explica)
  const quality = checkQuality(storyboard, { format: request.format, language: request.language, requestedSec: request.durationSec, timeline: built.timeline });
  writeJson(p.quality, quality);
  info(`Control de calidad: ${quality.score}/100 · ${quality.issues.filter((x) => x.level === 'error').length} errores, ${quality.issues.filter((x) => x.level === 'warn').length} avisos`);
  for (const q of quality.issues.filter((x) => x.level === 'error')) warn(`Calidad: ${q.message}`);

  // Render
  const ctx: StageContext = {
    projectId: id,
    stage: 'render',
    progress: (f, d) => progress(0.56 + 0.42 * f, d),
    info: (m) => info(m),
    warn,
  };
  const slug = slugify(storyboard.title) || 'video';
  const out = p.output(slug);
  const r = await renderDirectorVideo({ projectId: id, dir: p.dir, request, timeline: built.timeline, voice: track, sampleRate: fs48, outFile: out, ctx, log });
  const srtFile = out.replace(/\.mp4$/, '.srt');
  fs.writeFileSync(srtFile, r.srt);
  const credits = [...r.credits, ...assets.map((a) => a.credit)];
  if (credits.length) fs.writeFileSync(path.join(path.dirname(out), 'creditos.txt'), creditsText(storyboard.title, credits));
  const failed = r.verify.checks.filter((c) => !c.ok);
  for (const c of failed) warn(`Verificación: ${c.name} — ${c.detail}`);
  writeJson(p.report, { id, file: out, durationSec: built.durationSec, speed, verify: r.verify, mix: r.mix, music: r.music, segments: r.segments, quality: { score: quality.score, status: quality.status }, warnings });
  progress(1, 'Listo');
  return { id, file: out, srt: srtFile, durationSec: built.durationSec, storyboard, warnings, ok: failed.length === 0, segments: r.segments };
}

/**
 * Prepara todo lo necesario para componer (sin renderizar): voz por escena (caché por contenido),
 * tiempos por palabra, recursos visuales, línea de tiempo y pista de voz con SFX.
 * Lo usan el render y la vista previa del editor; solo se procesan las escenas que cambiaron.
 */
export async function prepareTimeline(o: {
  id: string;
  request: VideoRequest;
  storyboard: Storyboard;
  voice?: VoiceProvider;
  progress: (fraction: number, detail: string) => void;
  info: (m: string) => void;
  warn: (m: string) => void;
  log: ReturnType<typeof createLogger>;
}): Promise<{ built: BuiltTimeline; track: Float32Array; assets: SceneAsset[]; speed: number }> {
  const { id, request, storyboard, progress, info, warn, log } = o;
  const p = directorPaths(id);
  // Voz por escena, con ajuste de velocidad para acercarse a la duración pedida
  const voice = o.voice ?? createVoiceProvider();
  const voiceName = request.voice ?? voice.defaultVoice(request.language);
  const synthAll = async (speed: number) => {
    const clips = [];
    for (const [i, s] of storyboard.scenes.entries()) {
      progress(0.22 + (0.18 * i) / storyboard.scenes.length, `Voz: escena ${i + 1}/${storyboard.scenes.length}`);
      clips.push({ scene: s, clip: await voice.synthesize(s.narration, { voice: voiceName, speed }) });
    }
    return clips;
  };
  const savedSpeed = fs.existsSync(p.voiceSettings) ? readJson<{ speed: number }>(p.voiceSettings).speed : null;
  let speed = savedSpeed ?? request.voiceSpeed;
  let clips = await synthAll(speed);
  const overhead = LEAD_IN + TAIL + SCENE_GAP * (storyboard.scenes.length - 1) + 0.12 * (storyboard.scenes.length - 1);
  const estimate = (c: typeof clips) => c.reduce((a, x) => a + x.clip.durationSec, 0) + overhead;
  const est = estimate(clips);
  const ratio = est / request.durationSec;
  if (savedSpeed === null && (ratio > 1.08 || ratio < 0.85)) {
    const target = Math.max(0.9, Math.min(1.25, speed * ((est - overhead) / (request.durationSec - overhead))));
    if (Math.abs(target - speed) > 0.02) {
      info(`Duración estimada ${est.toFixed(1)}s para ${request.durationSec}s pedidos: velocidad de voz ${speed.toFixed(2)} → ${target.toFixed(2)}`);
      speed = target;
      clips = await synthAll(speed);
    }
  }

  writeJson(p.voiceSettings, { speed });

  // Tiempos por palabra
  const audio: SceneAudio[] = [];
  for (const [i, { scene, clip }] of clips.entries()) {
    progress(0.4 + (0.12 * i) / clips.length, `Sincronizando subtítulos: escena ${i + 1}/${clips.length}`);
    const w = await syncWords({ samples: clip.samples, sampleRate: clip.sampleRate, narration: scene.narration, language: request.language });
    if (w.method !== 'whisper') log.info(`${scene.id}: tiempos por palabra proporcionales (whisper no alineó)`);
    audio.push({ sceneId: scene.id, samples: clip.samples, durationSec: clip.durationSec, words: w.words });
  }

  // Recursos visuales
  progress(0.53, 'Asset Manager: recursos visuales');
  const previous = fs.existsSync(p.assets) ? readJson<SceneAsset[]>(p.assets) : [];
  const assets = await resolveAssets({ projectId: id, projectDir: p.dir, scenes: storyboard.scenes, format: request.format, warn, previous });
  writeJson(p.assets, assets);
  const images = new Map(assets.map((a) => [a.sceneId, { file: a.file, credit: `${a.credit.author} / ${a.credit.provider}`, ...(imageSize(path.join(p.dir, a.file)) ?? {}) }]));

  // Línea de tiempo + pista de voz (con SFX)
  const built = buildTimeline({ request, storyboard, audio, images });
  writeJson(p.timeline, built.timeline);
  const fs48 = 48000;
  const track = new Float32Array(Math.round(built.durationSec * fs48));
  audio.forEach((a, i) => addAt(track, a.samples, built.voiceStarts[i]!, fs48, 0));
  if (request.sfx) {
    const tl = built.timeline;
    const base = request.sfxVolumeDb;
    for (const ts of tl.scenes) {
      const s = ts.scene;
      const startSec = ts.startFrame / tl.fps;
      // Efecto de entrada de la escena
      if (s.sfx !== 'none') addAt(track, synthSfx(s.sfx, fs48), Math.max(0, startSec + sfxLead(s.sfx) + (s.sfx === 'whoosh' || s.sfx === 'rise' || s.sfx === 'impact' ? 0 : 0.3)), fs48, base + SFX_TRIM[s.sfx]);
      // Efectos sincronizados con los elementos del componente (los mismos frames que la animación)
      if (request.sfxCues) {
        const words = tl.words.filter((w) => w.start >= startSec - 0.05 && w.start < startSec + ts.durationInFrames / tl.fps).map((w) => ({ text: w.text, start: w.start - startSec, end: w.end - startSec }));
        const plan = sceneCues(s, words, tl.fps, ts.durationInFrames);
        const cues = [...(plan.sfx ? plan.frames.map((f) => ({ frame: f, sfx: plan.sfx! })) : []), ...plan.extra.filter((x) => x.sfx).map((x) => ({ frame: x.frame, sfx: x.sfx! }))];
        for (const c of cues) addAt(track, synthSfx(c.sfx, fs48), startSec + c.frame / tl.fps, fs48, base - 6 + SFX_TRIM[c.sfx]);
      }
    }
  }
  fs.mkdirSync(path.dirname(p.voice), { recursive: true });
  writeWav(p.voice, { sampleRate: fs48, channels: [track] });
  info(`Línea de tiempo: ${built.durationSec.toFixed(1)}s (pedido ${request.durationSec}s)`);
  if (Math.abs(built.durationSec - request.durationSec) / request.durationSec > 0.15) {
    warn(`La duración final (${built.durationSec.toFixed(1)}s) se aleja más de un 15 % de la pedida (${request.durationSec}s).`);
  }

  return { built, track, assets, speed };
}

/** Versión para la vista previa: carga petición y storyboard guardados y devuelve la línea de tiempo. */
export async function prepareProjectTimeline(id: string): Promise<{ timeline: BuiltTimeline['timeline']; warnings: string[] }> {
  const p = directorPaths(id);
  const request = VideoRequestSchema.parse(readJson(p.request));
  const storyboard = StoryboardSchema.parse(readJson(p.storyboard));
  const warnings: string[] = [];
  const log = createLogger(`director:${id}`, p.log);
  const { built } = await prepareTimeline({ id, request, storyboard, progress: () => {}, info: () => {}, warn: (m) => warnings.push(m), log });
  return { timeline: built.timeline, warnings };
}
