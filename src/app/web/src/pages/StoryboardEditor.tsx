import React, { Suspense, lazy, useMemo, useState } from 'react';
import { ApiError, director, type DirectorScene, type DirectorStoryboard, type PreviewData } from '../api';
import { STYLES as STYLE_SYSTEMS } from '../../../../shared/director-styles';
import { checkQuality } from '../../../../shared/quality';
import { COMPOSITION_LABELS, ITEM_RULES, type Storyboard } from '../../../../shared/storyboard';
import { QualityPanel } from './QualityPanel';
import { TimelineStrip } from './TimelineStrip';
import { LayersPanel } from './LayersPanel';
// Remotion Player solo se descarga al abrir la vista previa
const ScenePreview = lazy(() => import('./ScenePreview').then((m) => ({ default: m.ScenePreview })));

const COMPOSITIONS = (Object.keys(COMPOSITION_LABELS) as Array<DirectorScene['composition']>).map((id) => ({ id, label: COMPOSITION_LABELS[id] }));
const TRANSITIONS = [
  { id: 'cut', label: 'Corte' },
  { id: 'slide-up', label: 'Deslizamiento' },
  { id: 'wipe', label: 'Barrido' },
  { id: 'fade', label: 'Fundido' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'iris', label: 'Iris (círculo)' },
  { id: 'push', label: 'Empuje lateral' },
  { id: 'bars', label: 'Barras' },
  { id: 'flash', label: 'Destello' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'blur', label: 'Desenfoque' },
  { id: 'flip', label: 'Giro 3D' },
  { id: 'tear', label: 'Papel rasgado' },
  { id: 'film', label: 'Quemado de película' },
];
const CAMERAS = [
  { id: 'push-in', label: 'Acercamiento lento' },
  { id: 'drift', label: 'Deriva lateral' },
  { id: 'none', label: 'Fija' },
];
const SFX = [
  { id: 'none', label: 'Ninguno' },
  { id: 'whoosh', label: 'Whoosh' },
  { id: 'pop', label: 'Pop' },
  { id: 'tick', label: 'Tick' },
  { id: 'click', label: 'Clic' },
  { id: 'notify', label: 'Notificación' },
  { id: 'impact', label: 'Impacto' },
  { id: 'rise', label: 'Subida (antes de revelar)' },
  { id: 'error', label: 'Error (alerta)' },
];
const STYLES = Object.values(STYLE_SYSTEMS).map((st) => ({ id: st.id, label: st.name, available: true }));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const WPS = 2.55;

/** Ayudas de edición por componente: qué significa cada campo. */
const HINTS: Partial<Record<DirectorScene['composition'], { items?: string; label?: string; value?: string }>> = {
  process: { items: 'Paso' },
  checklist: { items: 'Elemento' },
  notifications: { items: 'Vista previa del mensaje', label: 'Nombre de la app (genérico)', value: 'No leídos al final' },
  chat: { items: 'Mensaje (empieza por «>» si lo envía el negocio)', label: 'Línea final del sistema', value: 'Minutos de espera (reloj)' },
  funnel: { items: 'Etapa' },
  'bar-chart': { items: 'Etiqueta' },
  timeline: { items: 'Momento|Qué pasa' },
  'split-screen': { items: 'Antes|Después', label: 'Encabezados «A|B»' },
  calendar: { items: 'Cita («Mar 10:00 Corte»)', label: 'Texto del recordatorio' },
  flow: { items: 'Herramienta conectada', label: 'Nombre del núcleo' },
  collage: { items: 'Etiqueta' },
  'end-card': { items: 'Contacto (web, usuario)', label: 'Nombre de la marca' },
  'data-scatter': { items: 'Fuente de información' },
  'data-converge': { items: 'Fuente de información', label: 'Nombre del núcleo' },
  query: { items: 'Pregunta (1.º) y filas de respuesta', label: 'Modo: intro, bars, list, heatmap o segments' },
  'statement-close': { items: 'Sitio web', label: 'Marca (wordmark)' },
  counter: { label: 'Rótulo', value: 'Cifra' },
  progress: { label: 'Rótulo', value: 'Porcentaje' },
};

export function StoryboardEditor({ id, initial, format, language, onRendering }: { id: string; initial: DirectorStoryboard; format: '9:16' | '1:1' | '16:9'; language: 'es' | 'en'; onRendering: () => void }) {
  const [saved, setSaved] = useState<DirectorStoryboard>(initial);
  const [draft, setDraft] = useState<DirectorStoryboard>(() => structuredClone(initial));
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Record<number, string[]>>({});
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [previewOf, setPreviewOf] = useState<string | null>(null);
  const [previewStale, setPreviewStale] = useState(false);

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  // Control de calidad en vivo sobre el borrador (duraciones estimadas)
  const quality = useMemo(() => {
    try {
      return checkQuality(draft as unknown as Storyboard, { format, language });
    } catch {
      return null;
    }
  }, [draft, format, language]);
  const changed = useMemo(() => {
    const set = new Set<string>();
    draft.scenes.forEach((s, i) => {
      const before = saved.scenes[i];
      if (!before || JSON.stringify(before) !== JSON.stringify(s)) set.add(s.id);
    });
    return set;
  }, [draft, saved]);

  const updateScene = (sceneId: string, fn: (s: DirectorScene) => DirectorScene) => {
    setDraft((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === sceneId ? fn(structuredClone(s)) : s)) }));
    setPreviewStale(true);
  };
  const move = (i: number, dir: -1 | 1) => {
    setDraft((d) => {
      const scenes = [...d.scenes];
      const j = i + dir;
      if (j < 0 || j >= scenes.length) return d;
      [scenes[i], scenes[j]] = [scenes[j]!, scenes[i]!];
      return { ...d, scenes };
    });
    setPreviewStale(true);
  };
  const remove = (sceneId: string) => {
    if (draft.scenes.length <= 3) return setError('Un video necesita al menos 3 escenas.');
    setDraft((d) => ({ ...d, scenes: d.scenes.filter((s) => s.id !== sceneId) }));
    setPreviewStale(true);
  };

  const handle = async <T,>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.issues.length) {
        const byScene: Record<number, string[]> = {};
        for (const it of e.issues) if (it.path[0] === 'scenes' && typeof it.path[1] === 'number') (byScene[it.path[1]] ??= []).push(it.message);
        setIssues(byScene);
      }
      return null;
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    const r = await handle('save', () => director.saveStoryboard(id, draft));
    if (!r) return false;
    setSaved(r.storyboard);
    setDraft(structuredClone(r.storyboard));
    setIssues({});
    return true;
  };

  const loadPreview = async (sceneId: string | null) => {
    if (!(await save())) return;
    if (!preview || previewStale) {
      const p = await handle('preview', () => director.preview(id));
      if (!p) return;
      setPreview(p);
      setPreviewStale(false);
    }
    setPreviewOf(sceneId);
  };

  const regenerate = async (sceneId: string, mode: 'all' | 'visual', instruction: string) => {
    if (!(await save())) return;
    const r = await handle(`regen:${sceneId}`, () => director.regenerate(id, sceneId, mode, instruction));
    if (!r) return;
    setSaved(r.storyboard);
    setDraft(structuredClone(r.storyboard));
    setPreviewStale(true);
  };

  const render = async () => {
    if (!(await save())) return;
    const r = await handle('render', () => director.run(id));
    if (r) onRendering();
  };

  const discard = () => {
    setDraft(structuredClone(saved));
    setIssues({});
    setError(null);
  };

  return (
    <div className="editor">
      <div>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="row">
            <label className="muted" htmlFor="style">Estilo</label>
            {/* Con una dirección combinada, cambiar el estilo cambia su base y conserva la mezcla y los looks */}
            <select id="style" value={draft.direction?.base ?? draft.style} onChange={(e) => { setDraft({ ...draft, style: e.target.value, direction: draft.direction ? { ...draft.direction, base: e.target.value } : null }); setPreviewStale(true); }}>
              {!STYLES.some((s) => s.id === draft.style) && <option value={draft.style}>{draft.style}</option>}
              {STYLES.map((s) => <option key={s.id} value={s.id} disabled={!s.available}>{s.label}</option>)}
            </select>
            {draft.direction && (draft.direction.blend.length > 0 || draft.direction.looks.length > 0) && (
              <span className="muted" title={draft.direction.rationale ?? ''}>
                {draft.direction.blend.map((b) => ` + ${STYLE_SYSTEMS[b.style]?.name ?? b.style} (${b.dims.length} dim.)`).join('')}
                {draft.direction.looks.length ? ` · looks: ${draft.direction.looks.map((l) => STYLE_SYSTEMS[l]?.name ?? l).join(', ')}` : ''}
              </span>
            )}
          </div>
          <span className="muted">{draft.scenes.length} escenas · {changed.size ? `${changed.size} modificada(s)` : 'sin cambios'}</span>
        </div>
        <TimelineStrip id={id} preview={preview} selected={previewOf ?? open} onSelect={(sid) => { setOpen(sid); void loadPreview(sid); }} />
        <details className="motif-editor">
          <summary>Motivo persistente {draft.motif ? `· ${draft.motif.kind}` : '· ninguno'}</summary>
          <div className="grid-3" style={{ marginTop: 8 }}>
            <label>Tipo
              <select value={draft.motif?.kind ?? ''} onChange={(e) => { const kind = e.target.value as NonNullable<DirectorStoryboard['motif']>['kind'] | ''; setDraft({ ...draft, motif: kind ? { kind, position: draft.motif?.position ?? 'top-right', states: draft.motif?.states ?? { [draft.scenes[0]!.id]: '1' }, hideIn: draft.motif?.hideIn ?? [] } : null }); setPreviewStale(true); }}>
                <option value="">Ninguno</option>
                <option value="counter">Contador</option>
                <option value="clock">Reloj</option>
                <option value="tag">Etiqueta</option>
                <option value="progress">Progreso</option>
                <option value="dots">Puntos</option>
              </select>
            </label>
            {draft.motif && (
              <label>Posición
                <select value={draft.motif.position} onChange={(e) => { setDraft({ ...draft, motif: { ...draft.motif!, position: e.target.value as 'top-right' | 'top-left' } }); setPreviewStale(true); }}>
                  <option value="top-right">Arriba a la derecha</option>
                  <option value="top-left">Arriba a la izquierda</option>
                </select>
              </label>
            )}
          </div>
          {draft.motif && <p className="muted">El valor de cada escena se edita en su tarjeta («Motivo en esta escena»); las escenas sin valor heredan el anterior.</p>}
        </details>
        {draft.scenes.map((s, i) => (
          <SceneCard
            key={s.id}
            scene={s}
            index={i}
            count={draft.scenes.length}
            open={open === s.id}
            changed={changed.has(s.id)}
            issues={issues[i] ?? []}
            busy={busy}
            onToggle={() => setOpen(open === s.id ? null : s.id)}
            onChange={(fn) => updateScene(s.id, fn)}
            onMove={(d) => move(i, d)}
            onRemove={() => remove(s.id)}
            onPreview={() => loadPreview(s.id)}
            onRegenerate={(mode, ins) => regenerate(s.id, mode, ins)}
            motifValue={draft.motif ? (draft.motif.states[s.id] ?? '') : null}
            looks={draft.direction?.looks ?? []}
            onMotif={(v) => { if (!draft.motif) return; const states = { ...draft.motif.states }; if (v) states[s.id] = v; else delete states[s.id]; setDraft({ ...draft, motif: { ...draft.motif, states } }); setPreviewStale(true); }}
          />
        ))}
      </div>

      <aside className="editor-side">
        {preview ? (
          <>
            <Suspense fallback={<div className="preview-empty"><span className="muted">Cargando reproductor…</span></div>}>
              <ScenePreview data={preview} sceneId={previewOf} />
            </Suspense>
            <div className="row" style={{ justifyContent: 'space-between', margin: '8px 0 14px' }}>
              <span className="muted">{previewOf ? `Escena ${draft.scenes.findIndex((s) => s.id === previewOf) + 1} en bucle` : 'Video completo'}</span>
              {previewOf && <button className="link" onClick={() => setPreviewOf(null)}>Ver todo</button>}
            </div>
            {previewStale && <div className="warn" style={{ marginBottom: 10 }}>Hay cambios que la vista previa aún no muestra.</div>}
          </>
        ) : (
          <div className="preview-empty">
            <b>Vista previa instantánea</b>
            <span className="muted">Se reproduce en el navegador con la misma composición del video final, sin renderizar.</span>
          </div>
        )}
        <button className="btn ghost wide" disabled={busy !== null} onClick={() => loadPreview(previewOf)}>
          {busy === 'preview' ? 'Preparando voz y tiempos…' : preview && !previewStale ? 'Vista previa al día' : preview ? 'Actualizar vista previa' : 'Ver vista previa'}
        </button>
        <div className="row" style={{ margin: '10px 0' }}>
          <button className="btn" style={{ flex: 1, justifyContent: 'center' }} disabled={!dirty || busy !== null} onClick={save}>{busy === 'save' ? 'Guardando…' : 'Guardar'}</button>
          <button className="btn ghost" disabled={!dirty || busy !== null} onClick={discard}>Descartar</button>
        </div>
        <button className="btn gold wide" disabled={busy !== null} onClick={render}>{busy === 'render' ? 'Enviando…' : 'Renderizar cambios'}</button>
        <p className="muted" style={{ marginTop: 10 }}>Solo se vuelven a renderizar las escenas modificadas (y la siguiente si entra con transición). El resto se reutiliza.</p>
        {quality && <QualityPanel report={quality} compact />}
        {error && <div className="error">{error}</div>}
      </aside>
    </div>
  );
}

function SceneCard(props: {
  scene: DirectorScene;
  index: number;
  count: number;
  open: boolean;
  changed: boolean;
  issues: string[];
  busy: string | null;
  onToggle: () => void;
  onChange: (fn: (s: DirectorScene) => DirectorScene) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onPreview: () => void;
  onRegenerate: (mode: 'all' | 'visual', instruction: string) => void;
  motifValue: string | null;
  onMotif: (value: string) => void;
  looks: string[];
}) {
  const { scene: s, index: i, onChange, looks } = props;
  const [regen, setRegen] = useState(false);
  const [mode, setMode] = useState<'all' | 'visual'>('all');
  const [instruction, setInstruction] = useState('');
  const regenerating = props.busy === `regen:${s.id}`;
  const v = s.visual;
  const setVisual = (patch: Partial<DirectorScene['visual']>) => onChange((x) => ({ ...x, visual: { ...x.visual, ...patch } }));
  const nWords = words(s.onScreenText);
  const estSec = words(s.narration) / WPS;
  const rule = ITEM_RULES[s.composition];
  const hint = HINTS[s.composition] ?? {};
  const needsValue = s.composition === 'counter' || s.composition === 'progress';
  const showSeries = s.composition === 'bar-chart' || (s.composition === 'funnel' && v.series.length > 0);

  return (
    <article className={`scene edit ${props.open ? 'open' : ''} ${props.changed ? 'changed' : ''} ${props.issues.length ? 'invalid' : ''}`}>
      <header>
        <span className="num">{String(i + 1).padStart(2, '0')}</span>
        <select className="compact" value={s.composition} onChange={(e) => onChange((x) => ({ ...x, composition: e.target.value as DirectorScene['composition'] }))} aria-label="Composición">
          {COMPOSITIONS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        {props.changed && <span className="tag gold">modificada</span>}
        <span className="tools">
          <button className="icon" title="Subir" disabled={i === 0} onClick={() => props.onMove(-1)}>↑</button>
          <button className="icon" title="Bajar" disabled={i === props.count - 1} onClick={() => props.onMove(1)}>↓</button>
          <button className="icon" title="Vista previa de la escena" onClick={props.onPreview}>▶</button>
          <button className="icon" title="Regenerar con IA" onClick={() => setRegen(!regen)}>↻</button>
          <button className="icon" title="Eliminar escena" onClick={props.onRemove}>✕</button>
        </span>
      </header>

      <button className="scene-summary" onClick={props.onToggle}>
        <h3>{s.onScreenText}</h3>
        <p className="narration">“{s.narration}”</p>
        <span className="muted">{props.open ? 'Cerrar' : 'Editar'} · ~{estSec.toFixed(1)} s{s.minDurationSec ? ` · mín. ${s.minDurationSec} s` : ''}</span>
      </button>

      {props.issues.map((m) => <div key={m} className="warn">⚠ {m}</div>)}

      {regen && (
        <div className="regen">
          <input type="text" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Indicación opcional: «más concreto», «usa un ejemplo cotidiano»…" maxLength={400} />
          <div className="row">
            <label><input type="radio" checked={mode === 'all'} onChange={() => setMode('all')} /> Escena completa</label>
            <label><input type="radio" checked={mode === 'visual'} onChange={() => setMode('visual')} /> Solo visual (conserva la narración)</label>
            <button className="btn" disabled={props.busy !== null} onClick={() => props.onRegenerate(mode, instruction)}>{regenerating ? 'Regenerando…' : 'Regenerar'}</button>
          </div>
        </div>
      )}

      {props.open && (
        <div className="scene-form">
          <label>Texto en pantalla <span className={nWords > 9 ? 'warn' : 'muted'}>{nWords}/9 palabras</span>
            <input type="text" value={s.onScreenText} maxLength={70} onChange={(e) => onChange((x) => ({ ...x, onScreenText: e.target.value }))} />
          </label>
          <label>Expresión destacada <span className="muted">debe aparecer en el texto</span>
            <input type="text" value={v.emphasis ?? ''} onChange={(e) => setVisual({ emphasis: e.target.value || null })} />
          </label>
          <label>Narración <span className="muted">{words(s.narration)} palabras · ~{estSec.toFixed(1)} s de voz</span>
            <textarea value={s.narration} maxLength={320} onChange={(e) => onChange((x) => ({ ...x, narration: e.target.value }))} />
          </label>
          {rule && (
            <label>Elementos ({rule.min === rule.max ? rule.max : `${rule.min}–${rule.max}`}) <span className="muted">{hint.items ?? 'Elemento'} · máx. {rule.chars} caracteres{rule.pair ? ' por parte' : ''}</span>
              {Array.from({ length: rule.max }, (_, k) => (
                <div key={k} className={showSeries ? 'grid-4' : undefined}>
                  <input type="text" maxLength={rule.pair ? rule.chars * 2 + 1 : s.composition === 'chat' ? rule.chars + 2 : rule.chars} className={showSeries ? 'span-3' : undefined} value={v.items[k] ?? ''} placeholder={k < rule.min ? `${hint.items ?? 'Elemento'} ${k + 1}` : 'Opcional'}
                    onChange={(e) => { const items = [...v.items]; items[k] = e.target.value; const keep = items.map((x) => x ?? '').filter((x, idx) => x || idx < k); setVisual({ items: keep, series: showSeries ? keep.map((_, idx) => v.series[idx] ?? 0) : v.series }); }} />
                  {showSeries && <input type="number" value={v.series[k] ?? ''} placeholder="Valor" disabled={!v.items[k]} onChange={(e) => { const series = v.items.map((_, idx) => v.series[idx] ?? 0); series[k] = Number(e.target.value); setVisual({ series }); }} />}
                </div>
              ))}
            </label>
          )}
          {s.composition === 'funnel' && (
            <label className="check"><input type="checkbox" checked={v.series.length > 0} onChange={(e) => setVisual({ series: e.target.checked ? v.items.map(() => 0) : [] })} /> Mostrar cifras por etapa (requiere fuente)</label>
          )}
          {needsValue && (
            <div className="grid-4">
              <label>{hint.value ?? 'Cifra'}<input type="number" value={v.value ?? ''} onChange={(e) => setVisual({ value: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              <label>Prefijo<input type="text" maxLength={4} value={v.prefix ?? ''} onChange={(e) => setVisual({ prefix: e.target.value || null })} /></label>
              <label>Sufijo<input type="text" maxLength={8} value={v.suffix ?? ''} onChange={(e) => setVisual({ suffix: e.target.value || null })} /></label>
              <label>Rótulo<input type="text" maxLength={48} value={v.label ?? ''} onChange={(e) => setVisual({ label: e.target.value || null })} /></label>
            </div>
          )}
          {!needsValue && hint.value && (
            <label>{hint.value}<input type="number" value={v.value ?? ''} onChange={(e) => setVisual({ value: e.target.value === '' ? null : Number(e.target.value) })} /></label>
          )}
          {!needsValue && hint.label && (
            <label>{hint.label}<input type="text" maxLength={48} value={v.label ?? ''} onChange={(e) => setVisual({ label: e.target.value || null })} /></label>
          )}
          {(needsValue || v.series.length > 0) && (
            <label>Fuente verificable (obligatoria)<input type="text" maxLength={80} value={v.source ?? ''} placeholder="Organismo, año" onChange={(e) => setVisual({ source: e.target.value || null })} /></label>
          )}
          {(s.composition === 'bar-chart' || s.composition === 'funnel') && v.series.length > 0 && (
            <label>Unidad (sufijo)<input type="text" maxLength={8} value={v.suffix ?? ''} onChange={(e) => setVisual({ suffix: e.target.value || null })} /></label>
          )}
          {(s.composition === 'photo-focus' || s.composition === 'collage') && (
            <label>Búsqueda de foto (en inglés){s.composition === 'collage' ? ' · opcional' : ''}<input type="text" maxLength={60} value={v.assetQuery ?? ''} onChange={(e) => setVisual({ assetQuery: e.target.value || null })} /></label>
          )}
          <label className="check"><input type="checkbox" checked={s.inverted} onChange={(e) => onChange((x) => ({ ...x, inverted: e.target.checked }))} /> Escena en negativo (fondo oscuro)</label>
          {looks.length > 0 && (
            <label>Look de la escena
              <select value={s.look ?? ''} onChange={(e) => onChange((x) => ({ ...x, look: e.target.value || null }))}>
                <option value="">Estilo principal</option>
                {looks.map((l) => <option key={l} value={l}>{STYLE_SYSTEMS[l]?.name ?? l}</option>)}
              </select>
            </label>
          )}
          <div className="grid-3">
            <label>Transición de entrada
              <select value={i === 0 ? 'cut' : s.transition} disabled={i === 0} onChange={(e) => onChange((x) => ({ ...x, transition: e.target.value }))}>
                {TRANSITIONS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label>Cámara
              <select value={s.camera} onChange={(e) => onChange((x) => ({ ...x, camera: e.target.value }))}>
                {CAMERAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label>Efecto de sonido
              <select value={s.sfx} onChange={(e) => onChange((x) => ({ ...x, sfx: e.target.value }))}>
                {SFX.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
          </div>
          <div className="grid-3">
            <label>Ajuste de apariciones <span className="muted">{s.cueShift > 0 ? '+' : ''}{s.cueShift.toFixed(1)} s respecto a la voz</span>
              <input type="range" min={-2} max={2} step={0.1} value={s.cueShift} onChange={(e) => onChange((x) => ({ ...x, cueShift: Number(e.target.value) }))} />
            </label>
            <label>Toma de voz <span className="muted">{s.voiceTake ? `toma ${s.voiceTake + 1}` : 'primera toma'}</span>
              <button type="button" className="btn ghost" onClick={() => onChange((x) => ({ ...x, voiceTake: (x.voiceTake + 1) % 21 }))}>↻ Otra toma de esta escena</button>
            </label>
            {props.motifValue !== null && (
              <label>Motivo en esta escena<input type="text" maxLength={24} value={props.motifValue} placeholder="(hereda el anterior)" onChange={(e) => props.onMotif(e.target.value)} /></label>
            )}
          </div>
          <LayersPanel layers={s.layers} onChange={(layers) => onChange((x) => ({ ...x, layers }))} />
          <label>Duración mínima <span className="muted">{s.minDurationSec ? `${s.minDurationSec} s` : 'automática (según la narración)'}</span>
            <input type="range" min={0} max={15} step={0.5} value={s.minDurationSec ?? 0} onChange={(e) => { const n = Number(e.target.value); onChange((x) => ({ ...x, minDurationSec: n < 1.5 ? null : n })); }} />
          </label>
        </div>
      )}
    </article>
  );
}
