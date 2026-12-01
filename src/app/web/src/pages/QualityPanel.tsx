import React, { useState } from 'react';
import type { QualityReport } from '../api';

const LEVEL: Record<string, string> = { error: '✖', warn: '⚠', info: 'ℹ' };
const CHECK: Record<string, string> = { legibility: 'Legibilidad', contrast: 'Contraste', spelling: 'Ortografía', sync: 'Sincronía', pacing: 'Ritmo', variety: 'Variedad', duration: 'Duración', data: 'Cifras' };

/** Resultado del control de calidad (puntuación y problemas por escena). */
export function QualityPanel({ report, compact = false }: { report: QualityReport; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const visible = report.issues.filter((i) => all || i.level !== 'info');
  const tone = report.status === 'error' ? 'error' : report.status === 'warn' ? 'warn' : 'ok';
  return (
    <div className={`quality ${tone}`}>
      <div className="quality-head">
        <b className="quality-score">{report.score}</b>
        <span>
          <b>Control de calidad</b>
          <span className="muted"> · {report.checked.join(' · ')}</span>
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="muted">{report.issues.length ? 'Solo sugerencias menores.' : 'Sin problemas detectados.'}</p>
      ) : (
        <ul>
          {(compact ? visible.slice(0, 6) : visible).map((i, k) => (
            <li key={k} className={i.level}>
              <span>{LEVEL[i.level]}</span> <b>{CHECK[i.check]}</b> {i.message}
            </li>
          ))}
        </ul>
      )}
      {report.issues.some((i) => i.level === 'info') && (
        <button className="link" onClick={() => setAll(!all)}>{all ? 'Ocultar sugerencias' : `Ver sugerencias (${report.issues.filter((i) => i.level === 'info').length})`}</button>
      )}
    </div>
  );
}
