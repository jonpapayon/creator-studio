import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { invertStyle, type StyleSystem } from '../../../shared/director-styles';
import type { TimedWord } from '../../../shared/storyboard';
import type { Layout } from '../kit';

/**
 * Subtítulos sincronizados por palabra en la banda reservada del layout (nunca tapan gráficos).
 * Grupos cortos (máx. 4 palabras / 26 caracteres, 5 si así se cierra la frase; corte en puntuación); la palabra activa
 * se resalta con el color del estilo; la caja (píldora, bloque, consola o sin caja) también depende del estilo.
 */
interface Chunk {
  words: TimedWord[];
  start: number;
  end: number;
}

export function chunkWords(words: TimedWord[], maxWords = 4, maxChars = 26): Chunk[] {
  const out: Chunk[] = [];
  let cur: TimedWord[] = [];
  const flush = () => {
    if (cur.length) out.push({ words: cur, start: cur[0]!.start, end: cur[cur.length - 1]!.end });
    cur = [];
  };
  for (const w of words) {
    const len = cur.reduce((a, x) => a + x.text.length + 1, 0) + w.text.length;
    const gap = cur.length ? w.start - cur[cur.length - 1]!.end : 0;
    // Se tolera una palabra más si cierra la frase: evita dejar una palabra huérfana en pantalla
    const closes = /[.!?;:,]$/.test(w.text) && cur.length <= maxWords && len <= maxChars + 6;
    if (cur.length && !closes && (cur.length >= maxWords || len > maxChars)) flush();
    else if (cur.length && gap > 0.35) flush();
    cur.push(w);
    if (/[.!?;:,]$/.test(w.text)) flush();
  }
  flush();
  // Cada grupo permanece hasta que empieza el siguiente (máx. 0.6 s después de su última palabra)
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    out[i]!.end = next ? Math.min(next.start, out[i]!.end + 0.6) : out[i]!.end + 0.6;
  }
  return out;
}

export const Captions: React.FC<{ words: TimedWord[]; style: StyleSystem; layout: Layout; darkRanges?: Array<[number, number]>; styleRanges?: Array<[number, number, StyleSystem]> }> = ({ words, style: mainStyle, layout, darkRanges = [], styleRanges = [] }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  // Escenas con look propio: los subtítulos adoptan el estilo de esa escena
  const baseStyle = styleRanges.find(([a, b]) => t >= a && t < b)?.[2] ?? mainStyle;
  // Sobre escenas en negativo, los subtítulos usan la paleta invertida para no fundirse con el fondo
  const style = darkRanges.some(([a, b]) => t >= a && t < b) ? invertStyle(baseStyle) : baseStyle;
  // Estilo creador: grupos de 1–3 palabras (los subtítulos son el elemento visual principal)
  const creator = baseStyle.captions === 'creator';
  const chunks = useMemo(() => (creator ? chunkWords(words, 3, 18) : chunkWords(words)), [words, creator]);
  const chunk = chunks.find((c) => t >= c.start - 0.04 && t < c.end);
  if (!chunk) return null;
  const { u, captions } = layout;
  const p = style.palette;
  const enter = Math.min(1, (t - chunk.start + 0.04) / 0.12);
  const base: React.CSSProperties = { maxWidth: captions.w, textAlign: 'center', lineHeight: 1.18, opacity: enter, transform: `translateY(${(1 - enter) * 12 * u}px)` };
  let box: React.CSSProperties;
  let activeColor = p.accent;
  let activeScale = 1;
  let align: 'center' | 'flex-start' = 'center';
  let rule: React.ReactNode = null;
  switch (style.captions) {
    case 'creator':
      // Creador: grande, blanco con contorno negro, palabra activa en amarillo con golpe de escala
      box = { padding: `${4 * u}px ${8 * u}px`, color: '#FFFFFF', fontFamily: style.fonts.display, fontWeight: 900, fontSize: 78 * u, lineHeight: 1.05, textTransform: 'uppercase', letterSpacing: -1 * u, WebkitTextStroke: `${7 * u}px #111111`, paintOrder: 'stroke fill', textShadow: `0 ${6 * u}px 0 rgba(0,0,0,0.35)` };
      activeColor = p.accent.toLowerCase() === p.ink.toLowerCase() ? p.primary : p.accent;
      activeScale = 1.12;
      break;
    case 'minimal':
      // Minimal: texto pequeño y ligero, sin caja
      box = { padding: `${4 * u}px ${8 * u}px`, color: p.ink, fontFamily: style.fonts.text, fontWeight: 400, fontSize: 40 * u, letterSpacing: -0.2 * u, opacity: 0.92 };
      activeColor = p.primary === p.ink ? p.accent : p.primary;
      break;
    case 'editorial':
      // Editorial: alineado a la izquierda con un filete corto de color encima, como un pie de foto
      box = { padding: `${10 * u}px 0 0`, color: p.ink, fontFamily: style.fonts.text, fontWeight: 600, fontSize: 42 * u, textAlign: 'left', letterSpacing: -0.4 * u };
      activeColor = p.primary;
      align = 'flex-start';
      rule = <div style={{ width: 56 * u, height: 5 * u, backgroundColor: p.primary, marginBottom: 6 * u }} />;
      break;
    case 'tape':
      // Cinta: tira de papel girada con monoespaciada de máquina de escribir y extremos de cinta adhesiva
      box = { padding: `${12 * u}px ${26 * u}px`, backgroundColor: p.surface, color: p.ink, fontFamily: style.fonts.label, fontWeight: 700, fontSize: 40 * u, transform: `rotate(-1.2deg) ${base.transform}`, boxShadow: `${5 * u}px ${7 * u}px 0 rgba(0,0,0,0.18)`, borderLeft: `${14 * u}px solid ${p.accent}AA`, borderRight: `${14 * u}px solid ${p.accent}AA` };
      activeColor = p.primary;
      break;
    case 'block':
      // Brutalist: rectángulo negro, mayúsculas, sombra dura en rojo
      box = { padding: `${12 * u}px ${24 * u}px`, backgroundColor: p.ink, color: p.background, fontFamily: style.fonts.text, fontWeight: 700, fontSize: 50 * u, textTransform: 'uppercase', letterSpacing: -0.5 * u, boxShadow: `${8 * u}px ${8 * u}px 0 ${p.primary}` };
      activeColor = p.primary;
      break;
    case 'terminal':
      // Digital: consola translúcida con monoespaciada
      box = { padding: `${14 * u}px ${26 * u}px`, borderRadius: 6 * u, backgroundColor: `${p.background}E6`, border: `${2 * u}px solid ${p.primary}66`, color: p.ink, fontFamily: style.fonts.label, fontWeight: 700, fontSize: 40 * u };
      activeColor = p.primary;
      break;
    case 'lower':
      // Documentary: sin caja, blanco cálido con sombra para leerse sobre la foto
      box = { padding: `${6 * u}px ${10 * u}px`, color: p.ink, fontFamily: style.fonts.text, fontWeight: 600, fontSize: 52 * u, textShadow: `0 ${2 * u}px ${14 * u}px rgba(0,0,0,0.9), 0 0 ${3 * u}px rgba(0,0,0,0.8)` };
      activeColor = p.primary;
      break;
    default:
      // Píldora: la palabra activa nunca del mismo color que la caja (en negativo el acento puede coincidir con la tinta)
      activeColor = p.accent.toLowerCase() === p.ink.toLowerCase() ? p.primary : p.accent;
      box = { padding: `${14 * u}px ${28 * u}px`, borderRadius: 22 * u, backgroundColor: p.ink, fontFamily: style.fonts.text, fontWeight: 800, fontSize: 54 * u, color: p.surface, boxShadow: `0 ${12 * u}px ${30 * u}px rgba(0,0,0,0.18)` };
  }
  // La escala de la palabra activa crece hacia los lados (desde el centro): se compensa con margen (≈0,62 em por letra)
  const grow = (t: string) => +(((activeScale - 1) / 2) * t.length * 0.62).toFixed(3);
  return (
    <div style={{ position: 'absolute', left: captions.x, top: captions.y, width: captions.w, height: captions.h, display: 'flex', flexDirection: 'column', alignItems: align, justifyContent: 'center' }}>
      {rule}
      <div style={{ ...base, ...box }}>
        {chunk.words.map((w, i) => {
          // Una sola palabra activa: la última que ha empezado
          const next = chunk.words[i + 1];
          const active = t >= w.start && (!next || t < next.start);
          return (
            <React.Fragment key={i}>
              {/* Con golpe de escala la palabra es inline-block: el espacio va como margen (un espacio de texto se pierde bajo la escala y el contorno) */}
              <span style={{ color: active ? activeColor : undefined, display: activeScale !== 1 ? 'inline-block' : undefined, marginLeft: active && activeScale !== 1 ? `${grow(w.text)}em` : undefined, marginRight: activeScale !== 1 ? `${(i < chunk.words.length - 1 ? 0.3 : 0) + (active ? grow(w.text) : 0)}em` : undefined, transform: active && activeScale !== 1 ? `scale(${activeScale})` : undefined }}>{w.text}</span>
              {activeScale === 1 && i < chunk.words.length - 1 ? ' ' : ''}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
