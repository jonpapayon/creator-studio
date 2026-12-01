import React, { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, Audio, continueRender, delayRender, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { DIRECTOR_FONT_FILES, INTENSITY_SCALE, invertStyle, resolveTransition, STYLES, type StyleSystem } from '../../shared/director-styles';
import type { DirectorTimeline, TimedScene, TransitionType } from '../../shared/storyboard';
import { Backdrop } from './components/Backdrop';
import { BarChart } from './components/BarChart';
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
import { easeInOut, lerp, makeLayout, progress, SceneContext, type Layout, type SceneEnv } from './kit';

export interface DirectorMainProps {
  timeline: DirectorTimeline | null;
  baseUrl: string;
  /** Solo en la vista previa del editor (Player): pista de voz. El render final es mudo y el audio se mezcla aparte. */
  audioSrc?: string | null;
  [key: string]: unknown;
}

function useFonts() {
  const [handle] = useState(() => delayRender('Cargando fuentes del Director'));
  useEffect(() => {
    Promise.all(
      DIRECTOR_FONT_FILES.map((f) =>
        new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, { weight: String(f.weight), style: f.style ?? 'normal' }).load().then((ff) => document.fonts.add(ff)),
      ),
    )
      .catch((e) => console.error('Error cargando fuentes', e))
      .finally(() => continueRender(handle));
  }, [handle]);
}

/** Composición de una escena según el componente elegido por el storyboard. */
const SceneContent: React.FC<{ ts: TimedScene; lang: 'es' | 'en' }> = ({ ts, lang }) => {
  const s = ts.scene;
  switch (s.composition) {
    case 'kinetic-title':
      return <KineticTitle text={s.onScreenText} emphasis={s.visual.emphasis} />;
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
  }
};

/**
 * Marco de escena: cámara virtual (push-in / drift), transición de entrada propia y
 * transición de salida acompasada con la entrada de la escena siguiente.
 */
const SceneFrame: React.FC<{ ts: TimedScene; next: TimedScene | undefined; style: StyleSystem; env: SceneEnv; children: React.ReactNode }> = ({ ts, next, style, env, children }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const k = INTENSITY_SCALE[env.intensity];
  const T = style.transitionFrames;
  const dur = ts.durationInFrames;
  // Cámara
  const life = progress(frame, 0, dur + ts.overlapOut, (x) => x);
  let camScale = 1;
  let camX = 0;
  if (ts.scene.camera === 'push-in') camScale = 1 + 0.05 * k * life;
  if (ts.scene.camera === 'drift') {
    camScale = 1.03;
    camX = lerp(life, -18, 18) * k * env.layout.u;
  }
  // Entrada
  const tin: TransitionType = resolveTransition(style, ts.scene.transition);
  const pin = tin === 'cut' ? 1 : progress(frame, 0, T, easeInOut);
  let inStyle: React.CSSProperties = {};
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
  // Salida (mientras entra la siguiente)
  let outStyle: React.CSSProperties = {};
  if (next && ts.overlapOut > 0 && frame > dur) {
    const po = progress(frame, dur, dur + ts.overlapOut, easeInOut);
    const tn = resolveTransition(style, next.scene.transition);
    if (tn === 'slide-up') outStyle = { transform: `translateY(${-po * height * 0.25}px)` };
    if (tn === 'zoom') outStyle = { transform: `scale(${lerp(po, 1, 0.92)})` };
    if (tn === 'wipe') outStyle = { transform: `translateX(${-po * width * 0.08}px)` };
    if (tn === 'push') outStyle = { transform: `translateX(${-po * width}px)` };
    if (tn === 'iris') outStyle = { transform: `scale(${lerp(po, 1, 0.94)})`, filter: `brightness(${lerp(po, 1, 0.7)})` };
  }
  return (
    <AbsoluteFill style={inStyle}>
      <AbsoluteFill style={outStyle}>
        <SceneContext.Provider value={env}>
          <Backdrop />
          <AbsoluteFill style={{ transform: `translateX(${camX}px) scale(${camScale})`, transformOrigin: '50% 45%' }}>
            {children}
            {/* Capas superpuestas en escenas que no son canvas: en el área de contenido completa */}
            {ts.scene.composition !== 'canvas' && ts.scene.layers.length > 0 && <LayerStack scene={ts.scene} area={env.layout.content} image={ts.image} />}
          </AbsoluteFill>
        </SceneContext.Provider>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const DirectorMain: React.FC<DirectorMainProps> = ({ timeline, baseUrl, audioSrc }) => {
  useFonts();
  const { width, height, fps } = useVideoConfig();
  const layout: Layout | null = useMemo(() => (timeline ? makeLayout(timeline.format, width, height) : null), [timeline, width, height]);
  if (!timeline || !layout) {
    return <AbsoluteFill style={{ backgroundColor: '#F3EFE6', justifyContent: 'center', alignItems: 'center', fontFamily: 'Inter', fontWeight: 800, fontSize: 80 }}>AI Video Director</AbsoluteFill>;
  }
  const style = STYLES[timeline.style];
  return (
    <AbsoluteFill style={{ backgroundColor: style.palette.background }}>
      {timeline.scenes.map((ts, i) => {
        const startSec = ts.startFrame / fps;
        const env: SceneEnv = {
          style: ts.scene.inverted ? invertStyle(style) : style,
          intensity: timeline.intensity,
          layout,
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
            <SceneFrame ts={ts} next={timeline.scenes[i + 1]} style={env.style} env={env}>
              <SceneContent ts={ts} lang={timeline.language} />
            </SceneFrame>
          </Sequence>
        );
      })}
      {timeline.motif && <MotifOverlay motif={timeline.motif} timeline={timeline} style={style} layout={layout} />}
      {timeline.subtitles && (
        <Captions
          words={timeline.words}
          style={style}
          layout={layout}
          darkRanges={timeline.scenes.filter((ts) => ts.scene.inverted).map((ts) => [ts.startFrame / fps, (ts.startFrame + ts.durationInFrames) / fps] as [number, number])}
        />
      )}
      {audioSrc && <Audio src={audioSrc} />}
    </AbsoluteFill>
  );
};
