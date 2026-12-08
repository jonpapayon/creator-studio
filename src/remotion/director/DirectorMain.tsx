import React, { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, Audio, continueRender, delayRender, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { DIRECTOR_FONT_FILES, INTENSITY_SCALE, invertStyle, resolveTransition, styleFontFamilies, timelineStyle, type StyleSystem } from '../../shared/director-styles';
import { normWord } from '../../shared/cues';
import { Texture } from './treatment';
import { DEFAULT_STAGING, type DirectorTimeline, type Staging, type TimedScene, type TransitionType } from '../../shared/storyboard';
import { Backdrop } from './components/Backdrop';
import { BarChart } from './components/BarChart';
import { LineChart } from './components/LineChart';
import { MapChart } from './components/MapChart';
import { Calendar } from './components/Calendar';
import { Captions } from './components/Captions';
import { Chat } from './components/Chat';
import { Checklist } from './components/Checklist';
import { Collage } from './components/Collage';
import { Counter } from './components/Counter';
import { EndCard } from './components/EndCard';
import { Flow } from './components/Flow';
import { Funnel } from './components/Funnel';
import { KineticTitle } from './components/KineticTitle';
import { TypePoster } from './components/TypePoster';
import { Notifications } from './components/Notifications';
import { PhotoFocus } from './components/PhotoFocus';
import { ProcessDiagram } from './components/ProcessDiagram';
import { ProgressMeter } from './components/ProgressMeter';
import { SplitScreen } from './components/SplitScreen';
import { Timeline } from './components/Timeline';
import { NetworkTitle } from './components/NetworkTitle';
import { DataScatter } from './components/DataScatter';
import { DataConverge } from './components/DataConverge';
import { Query } from './components/Query';
import { StatementClose } from './components/StatementClose';
import { Canvas } from './components/Canvas';
import { LayerStack } from './layers/LayerView';
import { MotifOverlay } from './layers/MotifOverlay';
import { easeInOut, easeOut, fontFit, lerp, makeLayout, progress, rand, SceneContext, type Layout, type SceneEnv } from './kit';

export interface DirectorMainProps {
  timeline: DirectorTimeline | null;
  baseUrl: string;
  /** Solo en la vista previa del editor (Player): pista de voz. El render final es mudo y el audio se mezcla aparte. */
  audioSrc?: string | null;
  /** Solo QA visual (scripts/qa-frames.ts): renderiza solo el fondo o solo el contenido para medir choques. */
  qaLayer?: 'backdrop' | 'content' | null;
  [key: string]: unknown;
}

function useFonts(families: string[] | null): boolean {
  const [handle] = useState(() => delayRender('Cargando fuentes del Director'));
  const [ready, setReady] = useState(false);
  const key = families ? families.join('|') : '*';
  useEffect(() => {
    // Solo las familias que usan los estilos del video (todas si aún no hay línea de tiempo)
    const files = families ? DIRECTOR_FONT_FILES.filter((f) => families.includes(f.family)) : DIRECTOR_FONT_FILES;
    Promise.all(
      files.map((f) =>
        new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, { weight: String(f.weight), style: f.style ?? 'normal' }).load().then((ff) => document.fonts.add(ff)),
      ),
    )
      .catch((e) => console.error('Error cargando fuentes', e))
      .finally(() => {
        // Las escenas se dibujan con las fuentes ya disponibles (medición de texto exacta)
        setReady(true);
        continueRender(handle);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, key]);
  return ready;
}

/** Desplazamiento vertical del bloque según el anclaje (fracción del alto del área de contenido). */
const ANCHOR_SHIFT: Record<Staging['anchor'], number> = { top: 0, center: 0.1, bottom: 0.2 };

/** Fondos de formas grandes que pueden competir con el texto. */
const DECORATIVE_BACKDROPS = new Set(['experimental', 'swiss', 'shapes', 'creator', 'retro']);

/**
 * Fondo decorativo según la puesta en escena. «auto»: los fondos de formas grandes se atenúan de forma uniforme
 * (sin costuras ni recortes), así nunca compiten con el texto; «full» los deja enteros para escenas de impacto.
 */
function backdropMaskFor(staging: Staging, backdrop: string): React.CSSProperties {
  if (staging.backdrop === 'full' || staging.backdrop === 'off') return {};
  if (staging.backdrop === 'quiet') return { opacity: 0.15 };
  return DECORATIVE_BACKDROPS.has(backdrop) ? { opacity: 0.35 } : {};
}

/** Composición de una escena según el componente elegido por el storyboard. */
const SceneContent: React.FC<{ ts: TimedScene; lang: 'es' | 'en' }> = ({ ts, lang }) => {
  const s = ts.scene;
  switch (s.composition) {
    case 'kinetic-title': {
      const st = s.staging ?? DEFAULT_STAGING;
      // El anclaje lo resuelve el propio cartel (no se desplaza el bloque entero)
      if (st.type !== 'style') return <TypePoster text={s.onScreenText} emphasis={s.visual.emphasis} mode={st.type} anchor={s.staging?.anchor ?? (st.type === 'giant' ? 'bottom' : 'top')} />;
      return <KineticTitle text={s.onScreenText} emphasis={s.visual.emphasis} />;
    }
    case 'counter':
      return <Counter text={s.onScreenText} visual={s.visual} lang={lang} />;
    case 'process':
      return <ProcessDiagram text={s.onScreenText} visual={s.visual} />;
    case 'progress':
      return <ProgressMeter text={s.onScreenText} visual={s.visual} lang={lang} />;
    case 'photo-focus':
      return <PhotoFocus text={s.onScreenText} emphasis={s.visual.emphasis} image={ts.image} />;
    case 'checklist':
      return <Checklist text={s.onScreenText} visual={s.visual} />;
    case 'notifications':
      return <Notifications scene={s} lang={lang} />;
    case 'chat':
      return <Chat scene={s} lang={lang} />;
    case 'funnel':
      return <Funnel scene={s} lang={lang} />;
    case 'bar-chart':
      return <BarChart scene={s} lang={lang} />;
    case 'timeline':
      return <Timeline scene={s} />;
    case 'split-screen':
      return <SplitScreen scene={s} />;
    case 'calendar':
      return <Calendar scene={s} lang={lang} />;
    case 'flow':
      return <Flow scene={s} lang={lang} />;
    case 'collage':
      return <Collage scene={s} image={ts.image} />;
    case 'end-card':
      return <EndCard scene={s} />;
    case 'network-title':
      return <NetworkTitle scene={s} />;
    case 'data-scatter':
      return <DataScatter scene={s} />;
    case 'data-converge':
      return <DataConverge scene={s} />;
    case 'query':
      return <Query scene={s} lang={lang} />;
    case 'statement-close':
      return <StatementClose scene={s} />;
    case 'canvas':
      return <Canvas scene={s} image={ts.image} />;
    case 'line-chart':
      return <LineChart scene={s} data={ts.data} lang={lang} />;
    case 'map':
      return <MapChart scene={s} data={ts.data} lang={lang} />;
  }
};

/**
 * Marco de escena: cámara virtual (push-in / drift), transición de entrada propia y
 * transición de salida acompasada con la entrada de la escena siguiente.
 */
const SceneFrame: React.FC<{ ts: TimedScene; next: TimedScene | undefined; nextStyle: StyleSystem | undefined; style: StyleSystem; env: SceneEnv; qaLayer?: DirectorMainProps['qaLayer']; children: React.ReactNode }> = ({ ts, next, nextStyle, style, env, qaLayer = null, children }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const k = INTENSITY_SCALE[env.intensity];
  const u = env.layout.u;
  const T = style.transitionFrames;
  const dur = ts.durationInFrames;
  const t = frame / fps;
  // Cámara del storyboard
  const life = progress(frame, 0, dur + ts.overlapOut, (x) => x);
  let camScale = 1;
  let camX = 0;
  let camY = 0;
  let camRot = 0;
  const staging = ts.scene.staging ?? DEFAULT_STAGING;
  // Quietud deliberada: sin cámara del storyboard ni del estilo
  const still = staging.hold;
  if (!still && ts.scene.camera === 'push-in') camScale = 1 + 0.05 * k * life;
  if (!still && ts.scene.camera === 'drift') {
    camScale = 1.03;
    camX = lerp(life, -18, 18) * k * u;
  }
  // Cámara en reposo del estilo: flotación lenta, cámara en mano u órbita (esta última la aplica la profundidad 3D)
  if (!still && style.camera.idle === 'float') {
    camY += Math.sin(t * 0.6) * 6 * u * k;
    camScale *= 1.012;
  }
  if (!still && style.camera.idle === 'handheld') {
    camX += (Math.sin(t * 1.7) * 0.6 + Math.sin(t * 3.1 + 1) * 0.4) * 4 * u * k;
    camY += (Math.cos(t * 1.3) * 0.6 + Math.sin(t * 2.6 + 2) * 0.4) * 4 * u * k;
    camRot += Math.sin(t * 0.9) * 0.25 * k;
    camScale *= 1.02;
  }
  // Golpe de zoom (creador, cinético) cuando la voz dice la palabra destacada
  if (!still && style.camera.punch && ts.scene.visual.emphasis) {
    const keys = ts.scene.visual.emphasis.split(/\s+/).map(normWord).filter((w) => w.length >= 3);
    const hit = env.words.find((w) => keys.includes(normWord(w.text)));
    if (hit) {
      const f0 = Math.round(hit.start * fps);
      const up = progress(frame, f0 - 2, f0 + 3, easeOut);
      const down = progress(frame, f0 + 3, f0 + 26, easeInOut);
      camScale *= 1 + 0.07 * k * up * (1 - down * 0.6);
    }
  }
  // Entrada
  const tin: TransitionType = resolveTransition(style, ts.scene.transition);
  const pin = tin === 'cut' ? 1 : progress(frame, 0, T, easeInOut);
  let inStyle: React.CSSProperties = {};
  let overlay: React.ReactNode = null;
  if (tin === 'fade') inStyle = { opacity: pin };
  if (tin === 'slide-up') inStyle = { transform: `translateY(${(1 - pin) * height}px)` };
  if (tin === 'wipe') inStyle = { clipPath: `inset(0 ${(1 - pin) * 100}% 0 0)` };
  if (tin === 'zoom') inStyle = { opacity: pin, transform: `scale(${lerp(pin, 1.18, 1)})` };
  // Transiciones originales: iris (círculo que se abre), empuje lateral y barras que se rellenan
  if (tin === 'iris') inStyle = { clipPath: `circle(${pin * 75}% at 50% 45%)` };
  if (tin === 'push') inStyle = { transform: `translateX(${(1 - pin) * width}px)` };
  if (tin === 'bars') {
    const H = Math.round(height / 8);
    const mask = `repeating-linear-gradient(180deg, #000 0 ${pin * H}px, transparent ${pin * H}px ${H}px)`;
    inStyle = pin >= 1 ? {} : { WebkitMaskImage: mask, maskImage: mask };
  }
  // Transiciones del sistema de estilos ampliado
  if (tin === 'flash' && pin < 1) overlay = <AbsoluteFill style={{ backgroundColor: '#FFFFFF', opacity: 1 - pin }} />;
  if (tin === 'blur' && pin < 1) inStyle = { opacity: pin, filter: `blur(${(1 - pin) * 28 * u}px)`, transform: `scale(${lerp(pin, 1.05, 1)})` };
  if (tin === 'flip' && pin < 1) inStyle = { transform: `perspective(${1800 * u}px) rotateY(${(1 - pin) * -88}deg)`, transformOrigin: '0% 50%' };
  if (tin === 'glitch' && pin < 1) {
    const step = Math.floor(frame / 2);
    const a = rand(step * 3.3) * 100;
    const b = Math.min(100, a + 20 + rand(step * 1.7) * 40);
    inStyle = pin > 0.85 ? {} : { transform: `translateX(${(rand(step) - 0.5) * 60 * u}px)`, clipPath: rand(step * 9.1) > 0.4 ? `inset(${a}% 0 ${100 - b}% 0)` : undefined, filter: `hue-rotate(${rand(step * 5) * 180}deg) saturate(1.6)` };
    overlay = pin > 0.85 ? null : <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent ${a}%, ${style.palette.primary}55 ${a}%, ${style.palette.primary}55 ${a + 3}%, transparent ${a + 3}%)`, mixBlendMode: 'screen' }} />;
  }
  if (tin === 'tear' && pin < 1) {
    // Papel rasgado que se retira hacia la izquierda
    const edge = (1 - pin) * 112 - 6;
    const pts = Array.from({ length: 18 }, (_, i) => `${Math.max(0, edge + (rand(i * 2.7) - 0.5) * 6)}% ${(i / 17) * 100}%`);
    inStyle = { clipPath: `polygon(100% 0%, ${pts.join(', ')}, 100% 100%)` };
  }
  if (tin === 'film' && pin < 1) {
    // Quemado de película: destello cálido, salto de fotograma y entrada brusca
    inStyle = { transform: `translateY(${frame % 3 === 0 && pin < 0.6 ? 14 * u : 0}px)`, opacity: Math.min(1, pin * 1.6) };
    overlay = <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${30 + pin * 40}% 40%, rgba(255,190,90,${0.85 * (1 - pin)}) 0%, rgba(200,60,20,${0.5 * (1 - pin)}) 45%, transparent 75%)`, mixBlendMode: 'screen' }} />;
  }
  // Salida (mientras entra la siguiente)
  let outStyle: React.CSSProperties = {};
  if (next && ts.overlapOut > 0 && frame > dur) {
    const po = progress(frame, dur, dur + ts.overlapOut, easeInOut);
    const tn = resolveTransition(nextStyle ?? style, next.scene.transition);
    if (tn === 'slide-up') outStyle = { transform: `translateY(${-po * height * 0.25}px)` };
    if (tn === 'zoom') outStyle = { transform: `scale(${lerp(po, 1, 0.92)})` };
    if (tn === 'wipe') outStyle = { transform: `translateX(${-po * width * 0.08}px)` };
    if (tn === 'push') outStyle = { transform: `translateX(${-po * width}px)` };
    if (tn === 'iris') outStyle = { transform: `scale(${lerp(po, 1, 0.94)})`, filter: `brightness(${lerp(po, 1, 0.7)})` };
    if (tn === 'blur') outStyle = { filter: `blur(${po * 20 * u}px)`, opacity: 1 - po * 0.6 };
    if (tn === 'flip') outStyle = { transform: `perspective(${1800 * u}px) rotateY(${po * 88}deg)`, transformOrigin: '100% 50%' };
  }
  // Profundidad: 3D (perspectiva y órbita lenta de cámara) o capas (el fondo se mueve menos que el contenido).
  // El contenido se gira como un plano único (sin preserve-3d): sus capas son coplanares y, con preserve-3d,
  // el navegador las reordena en profundidad cuadro a cuadro (parpadeo de etiquetas sobre formas).
  const depth3d = style.depth === '3d';
  const orbit = depth3d ? { x: lerp(life, 7, 3) * k, y: Math.sin(t * 0.35 + env.index) * 7 * k } : null;
  // Anclaje vertical del bloque (puesta en escena): baja todo el contenido para equilibrar el cuadro vertical
  const poster = ts.scene.composition === 'kinetic-title' && staging.type !== 'style';
  const anchorDy = env.layout.vertical && !poster ? env.layout.content.h * ANCHOR_SHIFT[staging.anchor] : 0;
  const contentTransform = `translate(${camX}px, ${camY + anchorDy}px) scale(${camScale}) rotate(${camRot}deg)`;
  const backdropMask = backdropMaskFor(staging, style.backdrop);
  const backdropStyle: React.CSSProperties = style.depth === 'layered' ? { transform: `translate(${-camX * 0.35}px, ${-camY * 0.35}px) scale(1.03)` } : {};
  return (
    <AbsoluteFill style={inStyle}>
      <AbsoluteFill style={outStyle}>
        <SceneContext.Provider value={env}>
          {qaLayer !== 'content' && <AbsoluteFill style={{ backgroundColor: style.palette.background }} />}
          {qaLayer !== 'content' && staging.backdrop !== 'off' && (
            <AbsoluteFill style={{ ...backdropStyle, ...backdropMask }}>
              <Backdrop />
            </AbsoluteFill>
          )}
          <AbsoluteFill style={{ ...(depth3d ? { perspective: 1600 * u, perspectiveOrigin: '50% 40%' } : {}), visibility: qaLayer === 'backdrop' ? 'hidden' : undefined }}>
            <AbsoluteFill style={{ transform: orbit ? `rotateX(${orbit.x}deg) rotateY(${orbit.y}deg) ${contentTransform}` : contentTransform, transformOrigin: '50% 45%' }}>
              {children}
              {/* Capas superpuestas en escenas que no son canvas: en el área de contenido completa */}
              {ts.scene.composition !== 'canvas' && ts.scene.layers.length > 0 && <LayerStack scene={ts.scene} area={env.layout.content} image={ts.image} />}
            </AbsoluteFill>
          </AbsoluteFill>
          {!qaLayer && <Texture style={style} u={u} />}
        </SceneContext.Provider>
        {!qaLayer && overlay}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const DirectorMain: React.FC<DirectorMainProps> = ({ timeline, baseUrl, audioSrc, qaLayer = null }) => {
  const families = useMemo(() => {
    if (!timeline) return null;
    const all = [timelineStyle(timeline), ...Object.values(timeline.styles ?? {})];
    return [...new Set(all.flatMap(styleFontFamilies))];
  }, [timeline]);
  const fontsReady = useFonts(families);
  const { width, height, fps } = useVideoConfig();
  const layout: Layout | null = useMemo(() => (timeline ? makeLayout(timeline.format, width, height, timelineStyle(timeline).layout, fontFit(timelineStyle(timeline))) : null), [timeline, width, height]);
  if (timeline && layout && !fontsReady) return <AbsoluteFill style={{ backgroundColor: timelineStyle(timeline).palette.background }} />;
  if (!timeline || !layout) {
    return <AbsoluteFill style={{ backgroundColor: '#F3EFE6', justifyContent: 'center', alignItems: 'center', fontFamily: 'Inter', fontWeight: 800, fontSize: 80 }}>AI Video Director</AbsoluteFill>;
  }
  const style = timelineStyle(timeline);
  const sceneStyleOf = (ts: TimedScene) => timelineStyle(timeline, ts.scene.look);
  return (
    <AbsoluteFill style={{ backgroundColor: qaLayer === 'content' ? 'transparent' : style.palette.background }}>
      {timeline.scenes.map((ts, i) => {
        const startSec = ts.startFrame / fps;
        // Cada escena con su look (estilo secundario de la dirección) usa su propia composición y movimiento
        const own = sceneStyleOf(ts);
        const env: SceneEnv = {
          style: ts.scene.inverted ? invertStyle(own) : own,
          intensity: timeline.intensity,
          layout: own === style ? layout : makeLayout(timeline.format, width, height, own.layout, fontFit(own)),
          index: i,
          durationInFrames: ts.durationInFrames,
          baseUrl,
          total: timeline.scenes.length,
          words: timeline.words
            .filter((w) => w.start >= startSec - 0.05 && w.start < startSec + ts.durationInFrames / fps)
            .map((w) => ({ text: w.text, start: w.start - startSec, end: w.end - startSec })),
        };
        return (
          <Sequence key={ts.scene.id} from={ts.startFrame} durationInFrames={ts.durationInFrames + ts.overlapOut} name={`${ts.scene.id} · ${ts.scene.composition}`}>
            <SceneFrame ts={ts} next={timeline.scenes[i + 1]} nextStyle={timeline.scenes[i + 1] ? sceneStyleOf(timeline.scenes[i + 1]!) : undefined} style={env.style} env={env} qaLayer={qaLayer}>
              <SceneContent ts={ts.scene.staging?.headline === 'none' ? { ...ts, scene: { ...ts.scene, onScreenText: '' } } : ts} lang={timeline.language} />
            </SceneFrame>
          </Sequence>
        );
      })}
      {qaLayer !== 'backdrop' && timeline.motif && <MotifOverlay motif={timeline.motif} timeline={timeline} style={style} layout={makeLayout(timeline.format, width, height)} />}
      {qaLayer !== 'backdrop' && timeline.subtitles && (
        <Captions
          words={timeline.words}
          style={style}
          layout={layout}
          darkRanges={timeline.scenes.filter((ts) => ts.scene.inverted).map((ts) => [ts.startFrame / fps, (ts.startFrame + ts.durationInFrames) / fps] as [number, number])}
          styleRanges={timeline.scenes.filter((ts) => ts.scene.look && timeline.styles?.[ts.scene.look]).map((ts) => [ts.startFrame / fps, (ts.startFrame + ts.durationInFrames) / fps, sceneStyleOf(ts)] as [number, number, StyleSystem])}
        />
      )}
      {audioSrc && <Audio src={audioSrc} />}
    </AbsoluteFill>
  );
};
