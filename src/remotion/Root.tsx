import React from 'react';
import { Composition } from 'remotion';
import { DEFAULT_BRAND } from './brand/theme';
import { Main, type MainProps } from './compositions/Main';
import { DirectorMain, type DirectorMainProps } from './director/DirectorMain';


const defaultProps: MainProps = { edl: null, brand: DEFAULT_BRAND, baseUrl: 'http://127.0.0.1:4322/' };

const directorDefaults: DirectorMainProps = { timeline: null, baseUrl: 'http://127.0.0.1:4322/' };

export const RemotionRoot: React.FC = () => (
  <>
  <Composition
    id="CreatorStudioMain"
    component={Main}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={90}
    defaultProps={defaultProps}
    calculateMetadata={({ props }) => {
      const edl = props.edl;
      if (!edl) return {};
      return {
        durationInFrames: edl.output.durationInFrames,
        fps: edl.output.fps,
        width: edl.output.width,
        height: edl.output.height,
      };
    }}
  />
  <Composition
    id="DirectorMain"
    component={DirectorMain}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={90}
    defaultProps={directorDefaults}
    calculateMetadata={({ props }) => {
      const t = props.timeline;
      if (!t) return {};
      return { durationInFrames: t.durationInFrames, fps: t.fps, width: t.width, height: t.height };
    }}
  />
  </>
);
