import React from 'react';
import { AbsoluteFill, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import type { Edl } from '../../shared/schemas';
import { zoomAt } from '../animations/camera';

/**
 * Pista del presentador: cada segmento conservado (jump cut) es un Sequence que
 * reproduce el mezzanine desde srcStart. La cámara virtual escala alrededor del
 * rostro (transform-origin en el ancla), por lo que el rostro permanece visible
 * y nunca aparecen bordes vacíos.
 */
export const PresenterTrack: React.FC<{ edl: Edl; baseUrl: string }> = ({ edl, baseUrl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const { zoom, anchor } = zoomAt(t, edl.camera);
  const src = baseUrl + edl.source.file;
  const landscape = edl.source.width > edl.source.height;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})`, transformOrigin: `${anchor.x * 100}% ${anchor.y * 100}%` }}>
        {edl.video.segments.map((s) => {
          const from = Math.round(s.outStart * fps);
          const dur = Math.round(s.outEnd * fps) - from;
          if (dur <= 0) return null;
          return (
            <Sequence key={s.id} from={from} durationInFrames={dur} name={`Presentador ${s.id}`}>
              <OffthreadVideo
                src={src}
                muted
                trimBefore={Math.round(s.srcStart * fps)}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: landscape ? `${edl.source.framing.x * 100}% 50%` : '50% 50%',
                }}
              />
            </Sequence>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
