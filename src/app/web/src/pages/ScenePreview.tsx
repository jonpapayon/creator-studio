import React, { useEffect, useMemo, useRef } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { DirectorMain } from '../../../../remotion/director/DirectorMain';
import type { PreviewData } from '../api';

/**
 * Vista previa en el navegador con la misma composición que el render final (Remotion Player).
 * No renderiza nada en el servidor: es instantánea. Con `sceneId` reproduce solo esa escena en bucle.
 */
export function ScenePreview({ data, sceneId }: { data: PreviewData; sceneId: string | null }) {
  const ref = useRef<PlayerRef>(null);
  const t = data.timeline;
  const range = useMemo(() => {
    const ts = sceneId ? t.scenes.find((s) => s.scene.id === sceneId) : null;
    if (!ts) return null;
    return { inFrame: ts.startFrame, outFrame: Math.min(t.durationInFrames - 1, ts.startFrame + ts.durationInFrames + ts.overlapOut - 1) };
  }, [t, sceneId]);
  const inputProps = useMemo(() => ({ timeline: t, baseUrl: data.baseUrl, audioSrc: data.audio }), [t, data.baseUrl, data.audio]);

  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    p.seekTo(range?.inFrame ?? 0);
    p.play();
  }, [range]);

  return (
    <Player
      ref={ref}
      component={DirectorMain}
      inputProps={inputProps}
      durationInFrames={t.durationInFrames}
      compositionWidth={t.width}
      compositionHeight={t.height}
      fps={t.fps}
      controls
      loop={Boolean(range)}
      inFrame={range?.inFrame ?? null}
      outFrame={range?.outFrame ?? null}
      style={{ width: '100%', aspectRatio: `${t.width} / ${t.height}`, borderRadius: 14, overflow: 'hidden', background: '#000' }}
    />
  );
}
