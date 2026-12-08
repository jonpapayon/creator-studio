import fs from 'node:fs';
import path from 'node:path';
import type { StageContext } from '../../shared/events';
import { createLogger } from '../../shared/logger';
import { checkQuality } from '../../shared/quality';
import { StoryboardSchema, VideoRequestSchema, type Concept, type Storyboard, type VideoRequest } from '../../shared/storyboard';
import { writeWav } from '../audio/wav';
import { creditsText } from '../export/export';
import { readJson, slugify, writeJson } from '../projects/store';
import { directorPaths } from './store';
import { imageSize, resolveAssets, screenCredit, type SceneAsset } from './assets';
import { resolveSceneData } from '../data';
import { LEAD_IN, SCENE_GAP, TAIL } from './creative/budget';
import { LLMCreativeDirector, type CreativeBrief, type CreativeDirector } from './creative/director';
import { OfflineCreative } from './creative/offline';
import { LLMScriptGenerator, type Script, type ScriptGenerator } from './creative/script';
import { LLMStoryboardGenerator, type StoryboardGenerator } from './creative/storyboard';
import { LLMConceptDirector, type ConceptDirector } from './creative/concept';
import { LLMArtDirector, OfflineArtDirector, type ArtDirector, type DirectionProposal } from './creative/art-director';
import { extractNarration, verbatimScript } from './creative/verbatim';
import { ClaudeLLM, hasAnthropicCredentials } from './llm';
import { renderDirectorVideo } from './renderer';
import { addAt, characterizeSfx, SFX_TRIM, sfxLead, synthSfx as rawSfx } from './sfx';
import { libraryKinds, librarySample, type SfxKind } from './sfx-library';
import { timelineStyle } from '../../shared/director-styles';
import { layerEnterFrame, sceneCues } from '../../shared/cues';
import { syncWords } from './subtitles';
import { buildTimeline, type BuiltTimeline, type SceneAudio } from './timeline';
import { type VoiceProvider } from './voice';
import { defaultVoiceId, draftVoiceFor, estimateCost, narrateScenes, providerFor } from './narration/engine';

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
  /** Dirección creativa (estilo, mezcla y looks) cuando la petición pide «auto». */
  art: ArtDirector;
  /** Etapa de concepto (opcional: el generador local no la tiene). */
  concept?: ConceptDirector;
  director: CreativeDirector;
  script: ScriptGenerator;
  storyboard: StoryboardGenerator;
}

export function createCreativeStack(provider = process.env.DIRECTOR_LLM?.trim() || 'auto'): CreativeStack {
  if (provider === 'offline' || (provider === 'auto' && !hasAnthropicCredentials())) {
    const o = new OfflineCreative();
    return { name: 'offline', art: new OfflineArtDirector(), director: o, script: o, storyboard: o };
  }
  const llm = new ClaudeLLM();
  return { name: llm.name, art: new LLMArtDirector(llm), concept: new LLMConceptDirector(llm), director: new LLMCreativeDirector(llm), script: new LLMScriptGenerator(llm), storyboard: new LLMStoryboardGenerator(llm) };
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
  voice: string | null;
}

/** Ejecuta (o reanuda) un proyecto creado con createDirectorProject. */
export async function runDirector(opts: {
  id: string;
  creative?: CreativeStack;
  voice?: VoiceProvider;
  /** Borrador: voz rápida y salida aparte (<titulo>.borrador.mp4); no sustituye al resultado final. */
  draft?: boolean;
  onProgress?: (fraction: number, detail: string) => void;
  onInfo?: (m: string) => void;
}): Promise<DirectorResult> {
  const warnings: string[] = [];
  const progress = opts.onProgress ?? (() => {});
  const info = opts.onInfo ?? (() => {});
  const id = opts.id;
  const p = directorPaths(id);
  let request: VideoRequest = VideoRequestSchema.parse(readJson(p.request));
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
    // Etapa −1 — dirección creativa: si la petición deja el estilo en «auto», el Art Director la propone
    if (!request.direction && request.style === 'auto') {
      progress(0.005, 'Art Director: dirección creativa');
      let proposal: DirectionProposal | null = fs.existsSync(p.direction) ? readJson<DirectionProposal>(p.direction) : null;
      if (!proposal) {
        proposal = await creative.art.propose(request);
        writeJson(p.direction, proposal);
      }
      request = { ...request, direction: proposal.recommended };
      writeJson(p.request, request);
      const d = proposal.recommended;
      info(`Dirección creativa: «${d.name ?? d.base}» — base ${d.base}${d.blend.length ? ` + ${d.blend.map((b) => `${b.style} (${b.dims.join(', ')})`).join(', ')}` : ''}${d.looks.length ? ` · looks: ${d.looks.join(', ')}` : ''}${proposal.recent.length ? ` · recientes evitados: ${proposal.recent.join(', ')}` : ''}`);
    }
    // Etapa 0 — concepto: el elegido por el usuario o, si no hay, el recomendado de 2–3 propuestas
    progress(0.01, 'Concept Director: concepto');
    let concept: Concept | null = request.concept;
    if (!concept && fs.existsSync(p.concept)) concept = readJson<{ chosen: Concept }>(p.concept).chosen;
    if (!concept && creative.concept) {
      const proposal = await creative.concept.propose(request);
      concept = proposal.concepts[proposal.recommended] ?? null;
      writeJson(p.concept, { chosen: concept, ...proposal, source: 'auto' });
      info(`Concepto: «${concept?.title}» (recomendado entre ${proposal.concepts.length})`);
    } else if (concept && !fs.existsSync(p.concept)) writeJson(p.concept, { chosen: concept, source: 'user' });
    request = { ...request, concept };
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

  const tier = opts.draft ? 'draft' : 'final';
  const { built, track, assets, speed, voiceId } = await prepareTimeline({ id, request, storyboard, voice: opts.voice, tier, progress, info, warn, log });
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
  const out = opts.draft ? p.output(slug).replace(/\.mp4$/, '.borrador.mp4') : p.output(slug);
  const r = await renderDirectorVideo({ projectId: id, dir: p.dir, request, timeline: built.timeline, voice: track, sampleRate: fs48, outFile: out, ctx, log });
  const srtFile = out.replace(/\.mp4$/, '.srt');
  fs.writeFileSync(srtFile, r.srt);
  const credits = [...r.credits, ...assets.map((a) => a.credit)];
  if (credits.length) fs.writeFileSync(path.join(path.dirname(out), 'creditos.txt'), creditsText(storyboard.title, credits));
  const failed = r.verify.checks.filter((c) => !c.ok);
  for (const c of failed) warn(`Verificación: ${c.name} — ${c.detail}`);
  writeJson(opts.draft ? p.report.replace(/\.json$/, '.borrador.json') : p.report, { id, file: out, tier, voice: voiceId, durationSec: built.durationSec, speed, verify: r.verify, mix: r.mix, music: r.music, segments: r.segments, quality: { score: quality.score, status: quality.status }, warnings });
  progress(1, 'Listo');
  return { id, file: out, srt: srtFile, durationSec: built.durationSec, storyboard, warnings, ok: failed.length === 0, segments: r.segments, voice: voiceId };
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
  /** final: la voz elegida · draft: voz rápida si la elegida es lenta (vista previa y borradores). */
  tier?: 'draft' | 'final';
  progress: (fraction: number, detail: string) => void;
  info: (m: string) => void;
  warn: (m: string) => void;
  log: ReturnType<typeof createLogger>;
}): Promise<{ built: BuiltTimeline; track: Float32Array; assets: SceneAsset[]; speed: number; voiceId: string | null }> {
  const { id, request, storyboard, progress, info, warn, log } = o;
  const p = directorPaths(id);
  // Voz: Natural Voice Engine (análisis del guion → síntesis por frase → postproducción).
  // Un VoiceProvider explícito (pruebas) usa la síntesis directa por escena.
  let voiceId: string | null = null;
  const audio: SceneAudio[] = o.voice
    ? await legacyVoice(o.voice, request, storyboard, progress)
    : await (async () => {
        const finalVoice = request.voice ?? (await defaultVoiceId(request.language));
        voiceId = o.tier === 'draft' ? await draftVoiceFor(finalVoice, request.language) : finalVoice;
        if (voiceId !== finalVoice) info(`Borrador con voz rápida (${voiceId}); la voz final (${finalVoice}) se genera en el render final`);
        return naturalVoice(id, { ...request, voice: voiceId }, storyboard, progress, info, warn);
      })();
  const speed = audio.length ? request.voiceSpeed : 1;

  // Tiempos por palabra
  for (const [i, a] of audio.entries()) {
    const scene = storyboard.scenes[i]!;
    progress(0.4 + (0.12 * i) / audio.length, `Sincronizando subtítulos: escena ${i + 1}/${audio.length}`);
    const w = await syncWords({ samples: a.samples, sampleRate: 48000, narration: scene.narration, language: request.language });
    if (w.method !== 'whisper') log.info(`${scene.id}: tiempos por palabra proporcionales (whisper no alineó)`);
    a.words = w.words;
  }

  // Recursos visuales
  progress(0.53, 'Asset Manager: recursos visuales');
  const previous = fs.existsSync(p.assets) ? readJson<SceneAsset[]>(p.assets) : [];
  const assets = await resolveAssets({ projectId: id, projectDir: p.dir, scenes: storyboard.scenes, format: request.format, warn, info, previous, storyboard });
  writeJson(p.assets, assets);
  // Datos abiertos (OWID, Banco Mundial): una vez por referencia, guardados en data.json
  const sceneData = await resolveSceneData({ projectDir: p.dir, scenes: storyboard.scenes, lang: request.language, warn });
  const images = new Map(
    assets.map((a) => [
      a.sceneId,
      a.kind === 'video'
        ? { file: a.file, credit: screenCredit(a.credit), width: a.width, height: a.height, video: { durationSec: a.durationSec ?? 0 } }
        : { file: a.file, credit: screenCredit(a.credit), ...(a.credit.kind === 'document' ? { label: 'Documento' } : {}), ...(imageSize(path.join(p.dir, a.file)) ?? {}) },
    ]),
  );

  // Línea de tiempo + pista de voz (con SFX)
  const built = buildTimeline({ request, storyboard, audio, images, data: sceneData });
  writeJson(p.timeline, built.timeline);
  const fs48 = 48000;
  const track = new Float32Array(Math.round(built.durationSec * fs48));
  audio.forEach((a, i) => addAt(track, a.samples, built.voiceStarts[i]!, fs48, 0));
  if (request.sfx) {
    const tl = built.timeline;
    // Carácter y nivel de los efectos según el estilo (analógico, glitch, suave…)
    const st = timelineStyle(tl);
    // Muestra por aparición: de la biblioteca local (sfxMode auto/library, elegida por semilla) o sintetizada
    const lib = request.sfxMode === 'synth' ? new Set<SfxKind>() : libraryKinds();
    const missing = new Set<SfxKind>();
    const synthSfx = (t: SfxKind, sr: number, seed: string): Float32Array | null => {
      const sample = lib.has(t) ? librarySample(t, `${path.basename(p.dir)}:${seed}`) : null;
      if (!sample) {
        if (request.sfxMode !== 'synth') missing.add(t);
        if (request.sfxMode === 'library') return null;
      }
      return characterizeSfx(sample ? new Float32Array(sample) : rawSfx(t, sr), st.sfx.character, sr);
    };
    const put = (clip: Float32Array | null, at: number, gain: number) => clip && addAt(track, clip, at, fs48, gain);
    const base = request.sfxVolumeDb + st.sfx.levelDb;
    for (const ts of tl.scenes) {
      const s = ts.scene;
      const startSec = ts.startFrame / tl.fps;
      // Efecto de entrada de la escena
      // Transiciones originales sin efecto propio: barrido suave automático
      if (s.sfx === 'none' && request.sfxCues && ['iris', 'push', 'bars', 'flip', 'tear', 'film', 'glitch'].includes(s.transition)) put(synthSfx('whoosh', fs48, `${s.id}:transition`), Math.max(0, startSec - 0.12), base - 5);
      if (s.sfx !== 'none') put(synthSfx(s.sfx, fs48, `${s.id}:enter`), Math.max(0, startSec + sfxLead(s.sfx) + (s.sfx === 'whoosh' || s.sfx === 'rise' || s.sfx === 'impact' ? 0 : 0.3)), base + SFX_TRIM[s.sfx]);
      // Efectos sincronizados con los elementos del componente (los mismos frames que la animación)
      if (request.sfxCues) {
        const words = tl.words.filter((w) => w.start >= startSec - 0.05 && w.start < startSec + ts.durationInFrames / tl.fps).map((w) => ({ text: w.text, start: w.start - startSec, end: w.end - startSec }));
        const plan = sceneCues(s, words, tl.fps, ts.durationInFrames);
        const cues = [...(plan.sfx ? plan.frames.map((f) => ({ frame: f, sfx: plan.sfx! })) : []), ...plan.extra.filter((x) => x.sfx).map((x) => ({ frame: x.frame, sfx: x.sfx! }))];
        cues.forEach((c, k) => put(synthSfx(c.sfx, fs48, `${s.id}:cue:${k}`), startSec + c.frame / tl.fps, base - 6 + SFX_TRIM[c.sfx]));
        // Capas con efecto propio: suenan al entrar
        s.layers.forEach((l, k) => {
          if (l.sfx === 'none') return;
          const f = layerEnterFrame(l, k, words, tl.fps, ts.durationInFrames);
          put(synthSfx(l.sfx, fs48, `${s.id}:layer:${k}`), startSec + f / tl.fps, base - 6 + SFX_TRIM[l.sfx]);
        });
      }
    }
    if (missing.size)
      (request.sfxMode === 'library' ? warn : info)(
        request.sfxMode === 'library'
          ? `Efectos sin muestra en library/sfx (${[...missing].join(', ')}): no suenan (sfxMode = library). Importa con npm run sfx:import.`
          : `Efectos sintetizados por falta de muestra en library/sfx: ${[...missing].join(', ')}.`,
      );
  }
  fs.mkdirSync(path.dirname(p.voice), { recursive: true });
  writeWav(p.voice, { sampleRate: fs48, channels: [track] });
  info(`Línea de tiempo: ${built.durationSec.toFixed(1)}s (pedido ${request.durationSec}s)`);
  if (Math.abs(built.durationSec - request.durationSec) / request.durationSec > 0.15) {
    warn(`La duración final (${built.durationSec.toFixed(1)}s) se aleja más de un 15 % de la pedida (${request.durationSec}s).`);
  }

  return { built, track, assets, speed, voiceId };
}

/** Síntesis directa por escena con un VoiceProvider (compatibilidad y pruebas). */
async function legacyVoice(voice: VoiceProvider, request: VideoRequest, storyboard: Storyboard, progress: (f: number, d: string) => void): Promise<SceneAudio[]> {
  const voiceName = request.voice ?? voice.defaultVoice(request.language);
  const out: SceneAudio[] = [];
  for (const [i, s] of storyboard.scenes.entries()) {
    progress(0.22 + (0.18 * i) / storyboard.scenes.length, `Voz: escena ${i + 1}/${storyboard.scenes.length}`);
    const clip = await voice.synthesize(s.narration, { voice: voiceName, speed: request.voiceSpeed });
    out.push({ sceneId: s.id, samples: clip.samples, durationSec: clip.durationSec, words: [] });
  }
  return out;
}

/**
 * Natural Voice Engine + ajuste de duración sin deformar la voz: si sobra tiempo se alargan los planos
 * (más respiro visual), no se ralentiza la locución; si falta, se acelera como mucho un 8 %.
 */
async function naturalVoice(id: string, request: VideoRequest, storyboard: Storyboard, progress: (f: number, d: string) => void, info: (m: string) => void, warn: (m: string) => void): Promise<SceneAudio[]> {
  const p = directorPaths(id);
  const voice = request.voice ?? (await defaultVoiceId(request.language));
  const provider = providerFor(voice);
  const entry = (await provider.catalog()).find((v) => v.id === voice);
  if (entry && !entry.available) throw new Error(`La voz ${entry.name} no está disponible: ${entry.reason}`);
  const fullText = storyboard.scenes.map((s) => s.narration).join(' ');
  if (entry?.paid) {
    const cost = estimateCost(voice, fullText, undefined, request.voiceStyle);
    if (!request.allowPaid) throw new Error(`La voz ${entry.name} es de pago (≈US$${(cost ?? 0).toFixed(3)} para este guion). Autorízala explícitamente (casilla de coste en la interfaz o --allow-paid) o elige una voz gratuita.`);
    info(`Voz de pago autorizada: ${entry.name} · coste estimado ≈US$${(cost ?? 0).toFixed(3)}`);
  }
  const scenes = narrationScenes(storyboard);
  const narrate = (speed: number) =>
    narrateScenes(scenes, { voice, speed, style: request.voiceStyle, language: request.language, pronunciations: request.pronunciations, onProgress: (f, d) => progress(0.22 + 0.18 * f, d), onInfo: info });
  let speed = request.voiceSpeed;
  let narr = await narrate(speed);
  // Duración real de cada escena: la mayor entre su duración mínima (storyboard) y voz + pausa
  const minDur = new Map(storyboard.scenes.map((s) => [s.id, s.minDurationSec ?? 0]));
  const voiced = (x: (typeof narr)[number], i: number, n: typeof narr) => (i === 0 ? LEAD_IN : 0.12) + x.durationSec + (i < n.length - 1 ? x.gapAfterSec : TAIL);
  const total = (n: typeof narr) => n.reduce((a, x, i) => a + Math.max(minDur.get(x.sceneId) ?? 0, voiced(x, i, n)), 0);
  let est = total(narr);
  // Con una voz de pago no se acelera automáticamente: cambiaría todas las frases y se volverían a cobrar
  if (est > request.durationSec * 1.1 && provider.capabilities.perSegmentRate && entry?.paid) {
    warn(`La narración dura ${est.toFixed(1)}s para ${request.durationSec}s pedidos. Con una voz de pago no se acelera sola (habría que regenerar y pagar todas las frases): acorta el guion o sube la velocidad en el editor de narración.`);
  } else if (est > request.durationSec * 1.1 && provider.capabilities.perSegmentRate) {
    const target = Math.min(speed * 1.08, speed * (est / (request.durationSec * 1.05)));
    if (target - speed > 0.015) {
      info(`Narración de ${est.toFixed(1)}s para ${request.durationSec}s pedidos: ritmo ${speed.toFixed(2)} → ${target.toFixed(2)} (máx. +8 %)`);
      speed = target;
      narr = await narrate(speed);
      est = total(narr);
    }
  }
  // Tiempo sobrante → respiro visual al final de las escenas que la voz llena (máx. 1,5 s por escena),
  // con prioridad a ganchos, frases clave y remate. Las escenas con duración mínima ya tienen su respiro.
  const holds = new Map<string, number>();
  const spare = request.durationSec - est;
  if (spare > 0.5) {
    const open = narr.filter((x, i) => voiced(x, i, narr) >= (minDur.get(x.sceneId) ?? 0));
    const weight = (n: (typeof narr)[number]) => (n.segments.some((s) => s.role === 'key' || s.role === 'payoff' || s.role === 'hook') ? 2 : 1);
    const totalW = open.reduce((a, n) => a + weight(n), 0);
    for (const n of open) holds.set(n.sceneId, Math.round(Math.min(1.5, (spare * weight(n)) / totalW) * 100) / 100);
  }
  writeJson(p.voiceSettings, { voice, speed, engine: provider.name, style: request.voiceStyle, segments: narr.flatMap((n) => n.segments) });
  info(`Voz: ${entry?.name ?? voice} · ${narr.reduce((a, n) => a + n.segments.length, 0)} frases dirigidas · ${est.toFixed(1)}s de narración`);
  return narr.map((n, i) => ({
    sceneId: n.sceneId,
    samples: n.samples,
    durationSec: n.durationSec,
    words: [],
    gapAfter: i < narr.length - 1 ? Math.max(0.12, n.gapAfterSec - 0.12) : undefined,
    holdAfter: holds.get(n.sceneId) ?? 0,
  }));
}

/** Escenas tal como las recibe el motor de narración (mismo análisis en el pipeline y en el editor). */
export function narrationScenes(storyboard: Storyboard) {
  return storyboard.scenes.map((s) => ({ id: s.id, narration: s.narration, onScreenText: s.onScreenText, emphasis: s.visual.emphasis, voiceTake: s.voiceTake, voiceSegments: s.voiceSegments }));
}

/** Versión para la vista previa: carga petición y storyboard guardados y devuelve la línea de tiempo. */
export async function prepareProjectTimeline(id: string, tier: 'draft' | 'final' = 'draft'): Promise<{ timeline: BuiltTimeline['timeline']; warnings: string[] }> {
  const p = directorPaths(id);
  const request = VideoRequestSchema.parse(readJson(p.request));
  const storyboard = StoryboardSchema.parse(readJson(p.storyboard));
  const warnings: string[] = [];
  const log = createLogger(`director:${id}`, p.log);
  const { built } = await prepareTimeline({ id, request, storyboard, tier, progress: () => {}, info: () => {}, warn: (m) => warnings.push(m), log });
  return { timeline: built.timeline, warnings };
}
