import React from 'react';
import { AbsoluteFill, Sequence, useVideoConfig } from 'remotion';
import type { Edl, GraphicType } from '../../shared/schemas';
import type { Theme } from '../brand/theme';
import { ComparisonCard, DiagramCard, NumberCard } from './FullCards';
import { BrandTitle, HighlightWord, InfoCard, LabelGraphic, ProgressGraphic } from './TopGraphics';

type GfxComponent = React.FC<{ theme: Theme; total: number; props: Record<string, unknown> }>;

/** Registro de componentes: añadir un tipo nuevo = añadir una entrada aquí. */
const REGISTRY: Record<GraphicType, GfxComponent> = {
  number: NumberCard,
  comparison: ComparisonCard,
  diagram: DiagramCard,
  arrow: DiagramCard,
  card: InfoCard,
  label: LabelGraphic,
  progress: ProgressGraphic,
  highlight: HighlightWord,
  title: BrandTitle,
};

export const GraphicsLayer: React.FC<{ edl: Edl; theme: Theme; placement: 'full' | 'overlay' }> = ({ edl, theme, placement }) => {
  const { fps } = useVideoConfig();
  return (
    <>
      {edl.graphics
        .filter((g) => (placement === 'full' ? g.placement === 'full' : g.placement !== 'full'))
        .map((g) => {
          const from = Math.round(g.start * fps);
          const dur = Math.round(g.end * fps) - from;
          const C = REGISTRY[g.type];
          if (dur <= 0 || !C) return null;
          return (
            <Sequence key={g.id} from={from} durationInFrames={dur} name={`Gráfico ${g.type}`}>
              <AbsoluteFill>
                <C theme={theme} total={dur} props={g.props} />
              </AbsoluteFill>
            </Sequence>
          );
        })}
    </>
  );
};
