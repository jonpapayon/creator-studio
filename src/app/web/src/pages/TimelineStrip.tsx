import React, { useEffect, useState } from 'react';
import { director, type PreviewData } from '../api';

/**
 * Línea de tiempo del editor: bloques de escena proporcionales a su duración real, forma de onda de la voz
 * preparada y marcas de cada palabra. Clic en una escena = abrirla y verla en bucle.
 */
export function TimelineStrip({ id, preview, selected, onSelect }: { id: string; preview: PreviewData | null; selected: string | null; onSelect: (sceneId: string) => void }) {
  const [wave, setWave] = useState<{ peaks: number[]; durationSec: number } | null>(null);
  useEffect(() => {
    if (!preview) return;
    director.waveform(id).then(setWave).catch(() => setWave(null));
  }, [id, preview]);
  if (!preview) {
    return <div className="timeline-strip empty muted">La línea de tiempo aparece con la vista previa (voz y tiempos reales).</div>;
  }
  const t = preview.timeline;
  const total = t.durationInFrames / t.fps;
  const W = 1000;
  const x = (sec: number) => (sec / total) * W;
  return (
    <div className="timeline-strip">
      <svg viewBox={`0 0 ${W} 120`} preserveAspectRatio="none" style={{ width: '100%', height: 120, display: 'block' }}>
        {t.scenes.map((ts, i) => {
          const a = ts.startFrame / t.fps;
          const d = ts.durationInFrames / t.fps;
          const sel = ts.scene.id === selected;
          return (
            <g key={ts.scene.id} onClick={() => onSelect(ts.scene.id)} style={{ cursor: 'pointer' }}>
              <rect x={x(a)} y={0} width={Math.max(1, x(d) - 2)} height={44} fill={ts.scene.inverted ? '#1b1a17' : i % 2 ? '#efe7d6' : '#f6f0e3'} stroke={sel ? '#b88a53' : 'rgba(0,0,0,0.15)'} strokeWidth={sel ? 3 : 1} />
              <text x={x(a) + 6} y={18} fontSize={13} fill={ts.scene.inverted ? '#f1eadb' : '#171717'} style={{ pointerEvents: 'none' }}>
                {String(i + 1).padStart(2, '0')}
              </text>
              <text x={x(a) + 6} y={36} fontSize={11} fill={ts.scene.inverted ? '#bdb5a4' : '#69747b'} style={{ pointerEvents: 'none' }}>
                {ts.scene.composition} · {d.toFixed(1)}s
              </text>
            </g>
          );
        })}
        {wave &&
          wave.peaks.map((pk, i) => {
            const cx = (i / wave.peaks.length) * W * Math.min(1, wave.durationSec / total);
            const h = Math.max(1, pk * 34);
            return <rect key={i} x={cx} y={78 - h / 2} width={W / wave.peaks.length} height={h} fill="#b88a53" opacity={0.75} />;
          })}
        {t.words.map((w, i) => (
          <line key={i} x1={x(w.start)} x2={x(w.start)} y1={100} y2={110} stroke="#171717" strokeOpacity={0.35} />
        ))}
      </svg>
      <div className="row muted" style={{ justifyContent: 'space-between', fontSize: 12 }}>
        <span>0 s</span>
        <span>
          {t.scenes.length} escenas · {t.words.length} palabras · {total.toFixed(1)} s
        </span>
        <span>{total.toFixed(1)} s</span>
      </div>
    </div>
  );
}
