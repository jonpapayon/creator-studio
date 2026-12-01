import React from 'react';
import type { Layer } from '../api';

const TYPES: Array<{ id: Layer['type']; label: string }> = [
  { id: 'text', label: 'Texto' },
  { id: 'shape', label: 'Forma' },
  { id: 'icon', label: 'Icono' },
  { id: 'counter', label: 'Contador' },
  { id: 'connector', label: 'Conector' },
  { id: 'badge', label: 'Insignia' },
  { id: 'card', label: 'Tarjeta' },
  { id: 'particles', label: 'Partículas' },
  { id: 'bar', label: 'Barra' },
  { id: 'image', label: 'Imagen (foto de la escena)' },
];
const ANIMS: Layer['enter']['anim'][] = ['fade', 'rise', 'pop', 'draw', 'wipe', 'type', 'mask', 'none'];

export function newLayer(type: Layer['type']): Layer {
  return { type, x: 0.05, y: 0.1, w: 0.4, h: 0.15, text: type === 'icon' ? 'chat' : type === 'text' || type === 'badge' || type === 'card' ? 'Texto' : '', detail: type === 'shape' ? 'circle' : '', value: type === 'counter' || type === 'bar' ? 50 : null, tone: 'ink', size: 'm', from: null, to: null, enter: { anim: 'fade', word: null, sec: 0.5 }, exitSec: null, loop: 'none', sfx: 'none' };
}

/** Panel de capas de una escena: tipo, contenido, caja (fracciones del área), entrada (palabra o segundo) y movimiento. */
export function LayersPanel({ layers, onChange }: { layers: Layer[]; onChange: (layers: Layer[]) => void }) {
  const set = (k: number, patch: Partial<Layer>) => onChange(layers.map((l, i) => (i === k ? { ...l, ...patch } : l)));
  const num = (v: string, min = 0, max = 1) => Math.max(min, Math.min(max, Number(v)));
  return (
    <div className="layers-panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>Capas ({layers.length})</b>
        <select className="compact" value="" onChange={(e) => e.target.value && onChange([...layers, newLayer(e.target.value as Layer['type'])])}>
          <option value="">+ Añadir capa…</option>
          {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </div>
      {layers.length === 0 && <p className="muted">Sin capas. En «Composición libre» las capas forman la escena; en el resto, añaden detalles en los márgenes.</p>}
      {layers.map((l, k) => (
        <div key={k} className="layer-row">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="tag">{k + 1} · {TYPES.find((t) => t.id === l.type)?.label}</span>
            <span className="tools">
              <button className="icon" title="Subir (dibujar antes)" disabled={k === 0} onClick={() => { const c = [...layers]; [c[k - 1], c[k]] = [c[k]!, c[k - 1]!]; onChange(c); }}>↑</button>
              <button className="icon" title="Eliminar" onClick={() => onChange(layers.filter((_, i) => i !== k))}>✕</button>
            </span>
          </div>
          {l.type !== 'connector' && l.type !== 'particles' && (
            <div className="grid-4">
              <label className="span-3">{l.type === 'icon' ? 'Icono o palabra clave' : l.type === 'counter' || l.type === 'bar' ? 'Etiqueta' : 'Texto'}<input type="text" maxLength={80} value={l.text} onChange={(e) => set(k, { text: e.target.value })} /></label>
              <label>{l.type === 'shape' ? 'Forma' : l.type === 'counter' ? 'Sufijo' : 'Detalle'}<input type="text" maxLength={80} value={l.detail} placeholder={l.type === 'shape' ? 'rect, circle, ring, line, arrow' : ''} onChange={(e) => set(k, { detail: e.target.value })} /></label>
            </div>
          )}
          {l.type === 'connector' && (
            <div className="grid-4">
              <label>Desde capa<input type="number" min={1} max={layers.length} value={(l.from ?? 0) + 1} onChange={(e) => set(k, { from: Number(e.target.value) - 1 })} /></label>
              <label>Hasta capa<input type="number" min={1} max={layers.length} value={(l.to ?? 0) + 1} onChange={(e) => set(k, { to: Number(e.target.value) - 1 })} /></label>
            </div>
          )}
          <div className="grid-4">
            <label>X<input type="number" step={0.05} min={0} max={1} value={l.x} onChange={(e) => set(k, { x: num(e.target.value) })} /></label>
            <label>Y<input type="number" step={0.05} min={0} max={1} value={l.y} onChange={(e) => set(k, { y: num(e.target.value) })} /></label>
            <label>Ancho<input type="number" step={0.05} min={0.02} max={1} value={l.w} onChange={(e) => set(k, { w: num(e.target.value, 0.02) })} /></label>
            <label>Alto<input type="number" step={0.05} min={0.01} max={1} value={l.h} onChange={(e) => set(k, { h: num(e.target.value, 0.01) })} /></label>
          </div>
          <div className="grid-4">
            <label>Entrada
              <select value={l.enter.anim} onChange={(e) => set(k, { enter: { ...l.enter, anim: e.target.value as Layer['enter']['anim'] } })}>
                {ANIMS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label>Con la palabra<input type="text" maxLength={40} value={l.enter.word ?? ''} placeholder="(voz)" onChange={(e) => set(k, { enter: { ...l.enter, word: e.target.value || null } })} /></label>
            <label>o en el segundo<input type="number" step={0.1} min={0} max={30} value={l.enter.sec ?? ''} onChange={(e) => set(k, { enter: { ...l.enter, sec: e.target.value === '' ? null : Number(e.target.value) } })} /></label>
            <label>Color
              <select value={l.tone} onChange={(e) => set(k, { tone: e.target.value as Layer['tone'] })}>
                {['ink', 'primary', 'accent', 'muted', 'surface'].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>
          {(l.type === 'counter' || l.type === 'bar' || l.type === 'particles') && (
            <label>Valor<input type="number" value={l.value ?? ''} onChange={(e) => set(k, { value: e.target.value === '' ? null : Number(e.target.value) })} /></label>
          )}
        </div>
      ))}
    </div>
  );
}
