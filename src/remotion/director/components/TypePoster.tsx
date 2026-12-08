import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { normWord } from '../../../shared/cues';
import type { Staging } from '../../../shared/storyboard';
import { displayType, easeOut, fitDisplay, labelType, lerp, progress, useScene } from '../kit';

/**
 * Tipografía como imagen (cartel editorial), independiente del estilo: la escena la pide con `staging.type`.
 *  - giant: la palabra destacada a sangre (ajustada al ancho), revelada con máscara cuando la voz la dice;
 *           lo anterior a ella como antetítulo y lo posterior debajo (el orden de lectura se mantiene).
 *  - stack: una palabra por línea, al cuerpo que permite la más larga; la destacada en color primario.
 * El anclaje vertical lo da `staging.anchor` (por defecto abajo en giant, arriba en stack).
 */
export const TypePoster: React.FC<{ text: string; emphasis: string | null; mode: Exclude<Staging['type'], 'style'>; anchor: Staging['anchor'] }> = ({ text, emphasis, mode, anchor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, layout, words: spoken } = useScene();
  const { u, content } = layout;
  const p = style.palette;
  const words = text.split(/\s+/).filter(Boolean);
  const emphWords = (emphasis ?? '').split(/\s+/).map(normWord).filter(Boolean);
  const isEmph = (w: string) => emphWords.includes(normWord(w));
  // Instante en que la voz dice la palabra destacada (o el arranque si no la dice)
  // Se busca la palabra con más carga (la más larga) y se acepta su forma flexionada: «el peor» → «peores»
  const lead = emphWords.reduce((a, w) => (w.length > a.length ? w : a), '');
  const hit = spoken.find((w) => emphWords.includes(normWord(w.text))) ?? (lead.length >= 4 ? spoken.find((w) => normWord(w.text).startsWith(lead)) : undefined);
  const cue = hit ? Math.max(4, Math.round(hit.start * fps) - 3) : 6;

  if (mode === 'giant') {
    // Orden de lectura intacto: lo anterior como antetítulo, la palabra clave a sangre, lo posterior debajo
    const key = emphasis?.trim() || words.reduce((a, w) => (w.length > a.length ? w : a), '');
    const at = text.toLowerCase().indexOf(key.toLowerCase());
    const before = at >= 0 ? text.slice(0, at).trim() : '';
    const after = at >= 0 ? text.slice(at + key.length).trim() : text.replace(key, '').trim();
    const shownKey = at >= 0 ? text.slice(at, at + key.length) : key;
    // Cuerpo medido con la tipografía real para que la palabra ocupe el ancho sin cortarse (margen del 3 %)
    const size = fitDisplay(style, shownKey, content.w * 0.97, 90 * u, 420 * u);
    const lineH = size * 0.95;
    const small = 46 * u;
    const blockH = (before ? small * 1.6 : 0) + lineH + (after ? small * 1.6 : 0);
    const top = anchor === 'top' ? content.y : anchor === 'center' ? content.y + (content.h - blockH) / 2 : content.y + content.h - blockH;
    const reveal = progress(frame, cue, cue + 12, easeOut);
    const lead = progress(frame, 2, 14, easeOut);
    const tail = progress(frame, cue + 8, cue + 20, easeOut);
    const keyTop = top + (before ? small * 1.6 : 0);
    const smallStyle = (k: number, y: number): React.CSSProperties => ({ position: 'absolute', left: content.x, top: y, width: content.w, ...labelType(style, small), color: p.ink, opacity: k, transform: `translateY(${lerp(k, 20 * u, 0)}px)` });
    return (
      <>
        {before && <div style={smallStyle(lead, top)}>{before}</div>}
        <div style={{ position: 'absolute', left: content.x, top: keyTop, width: content.w, height: lineH, overflow: 'hidden' }}>
          <div style={{ ...displayType(style, size), lineHeight: 0.95, color: p.primary, whiteSpace: 'nowrap', transform: `translateY(${(1 - reveal) * 105}%)` }}>{shownKey}</div>
        </div>
        {after && <div style={smallStyle(tail, keyTop + lineH + small * 0.5)}>{after}</div>}
      </>
    );
  }

  // stack
  // La palabra más ancha (medida con la tipografía real) fija el cuerpo de toda la pila
  const size = Math.min(...words.map((w) => fitDisplay(style, w, content.w * 0.97, 80 * u, 260 * u)));
  const lineH = size * 0.98;
  const blockH = lineH * words.length;
  const top = anchor === 'bottom' ? content.y + content.h - blockH : anchor === 'center' ? content.y + (content.h - blockH) / 2 : content.y;
  return (
    <>
      {words.map((w, i) => {
        const e = progress(frame, 3 + i * Math.max(2, style.motion.staggerFrames), 15 + i * Math.max(2, style.motion.staggerFrames), easeOut);
        return (
          <div key={i} style={{ position: 'absolute', left: content.x, top: top + i * lineH, width: content.w, height: lineH, overflow: 'hidden' }}>
            <div style={{ ...displayType(style, size), lineHeight: 0.98, whiteSpace: 'nowrap', color: isEmph(w) ? p.primary : p.ink, transform: `translateY(${(1 - e) * 100}%)` }}>{w}</div>
          </div>
        );
      })}
    </>
  );
};
