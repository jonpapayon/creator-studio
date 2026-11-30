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

export const Captions: React.FC<{ words: TimedWord[]; style: StyleSystem; layout: Layout; darkRanges?: Array<[number, number]> }> = ({ words, style: baseStyle, layout, darkRanges = [] }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  // Sobre escenas en negativo, los subtítulos usan la paleta invertida para no fundirse con el fondo
  const style = darkRanges.some(([a, b]) => t >= a && t < b) ? invertStyle(baseStyle) : baseStyle;
  const chunks = useMemo(() => chunkWords(words), [words]);
  const chunk = chunks.find((c) => t >= c.start - 0.04 && t < c.end);
  if (!chunk) return null;
  const { u, captions } = layout;
  const p = style.palette;
  const enter = Math.min(1, (t - chunk.start + 0.04) / 0.12);
  const base: React.CSSProperties = { maxWidth: captions.w, textAlign: 'center', lineHeight: 1.18, opacity: enter, transform: `translateY(${(1 - enter) * 12 * u}px)` };
  let box: React.CSSProperties;
  let activeColor = p.accent;
  switch (style.captions) {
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
      box = { padding: `${14 * u}px ${28 * u}px`, borderRadius: 22 * u, backgroundColor: p.ink, fontFamily: style.fonts.text, fontWeight: 800, fontSize: 54 * u, color: p.surface, boxShadow: `0 ${12 * u}px ${30 * u}px rgba(0,0,0,0.18)` };
  }
  return (
    <div style={{ position: 'absolute', left: captions.x, top: captions.y, width: captions.w, height: captions.h, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ ...base, ...box }}>
        {chunk.words.map((w, i) => {
          // Una sola palabra activa: la última que ha empezado
          const next = chunk.words[i + 1];
          const active = t >= w.start && (!next || t < next.start);
          return (
            <span key={i} style={{ color: active ? activeColor : undefined }}>
              {w.text}
              {i < chunk.words.length - 1 ? ' ' : ''}
            </span>
          );
        })}
      </div>
    </div>
  );
};
