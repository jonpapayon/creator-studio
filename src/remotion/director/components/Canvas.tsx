import React from 'react';
import type { Scene, TimedScene } from '../../../shared/storyboard';
import { Headline, headlineBand, useScene } from '../kit';
import { LayerStack } from '../layers/LayerView';

/**
 * Composición libre: el titular arriba y, debajo, las capas que define el storyboard (piezas básicas con
 * posición, entrada atada a la voz y movimiento). Permite escenas originales sin escribir un componente nuevo.
 */
export const Canvas: React.FC<{ scene: Scene; image: TimedScene['image'] }> = ({ scene, image }) => {
  const { layout } = useScene();
  const { u, content, vertical } = layout;
  const band = headlineBand(scene.onScreenText, u, vertical, layout.hs);
  const area = { x: content.x, y: content.y + band.height + 20 * u, w: content.w, h: content.h - band.height - 20 * u };
  return (
    <>
      <Headline text={scene.onScreenText} emphasis={scene.visual.emphasis} top={content.y} left={content.x} width={content.w} size={band.size} />
      <LayerStack scene={scene} area={area} image={image} />
    </>
  );
};
