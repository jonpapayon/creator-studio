import React, { useMemo, useState } from 'react';
import { director, type Direction, type DirectionProposal, type DirectorOptions, type StyleDimension, type StyleOption, type VideoRequest } from '../api';

/**
 * Dirección creativa del video, sin obligar a elegir un estilo:
 * - Automática: el Art Director analiza el tema y propone (con alternativas) al generar o al pulsar «Proponer».
 * - Un estilo: catálogo agrupado por dirección (integrados y personalizados).
 * - Combinar: estilo base + dimensiones tomadas de otros estilos + looks para escenas concretas; se puede guardar.
 */
type Mode = 'auto' | 'single' | 'mix';

const PACE: Record<string, string> = { slow: 'pausado', measured: 'medido', brisk: 'ágil', rapid: 'rápido' };
const DENSITY: Record<string, string> = { sparse: 'poca información', balanced: 'equilibrado', dense: 'denso' };

export function DirectionPicker({ opts, form, onChange, onStyles }: { opts: DirectorOptions; form: VideoRequest; onChange: (patch: Partial<VideoRequest>) => void; onStyles: (styles: StyleOption[]) => void }) {
  const initial: Mode = form.direction && (form.direction.blend.length || form.direction.looks.length) ? 'mix' : form.style === 'auto' && !form.direction ? 'auto' : 'single';
  const [mode, setMode] = useState<Mode>(initial);
  const [proposal, setProposal] = useState<DirectionProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');
  const byId = useMemo(() => new Map(opts.styles.map((s) => [s.id, s])), [opts.styles]);
  const families = useMemo(() => {
    const m = new Map<string, StyleOption[]>();
    for (const s of opts.styles) {
      const k = s.custom ? 'Mis direcciones' : s.family;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()];
  }, [opts.styles]);

  const direction: Direction = form.direction ?? { base: form.style === 'auto' ? 'explainer-motion' : form.style, blend: [], looks: [], overrides: {} };
  const setDirection = (d: Direction | null) => onChange(d ? { direction: d, style: d.base } : { direction: null });
  const name = (id: string) => byId.get(id)?.name ?? id;

  const switchMode = (m: Mode) => {
    setMode(m);
    if (m === 'auto') onChange({ style: 'auto', direction: null });
    if (m === 'single') onChange({ style: direction.base, direction: null });
    if (m === 'mix') setDirection(direction);
  };

  const propose = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await director.proposeDirection({ ...form, style: 'auto', direction: null, prompt: form.prompt.trim() });
      setProposal(r);
      setDirection(r.recommended);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setError(null);
    try {
      const r = await director.saveStyle({ name: saveName.trim(), direction: { ...direction, name: saveName.trim() } });
      onStyles(r.styles);
      setSaveName('');
      onChange({ style: r.style.id, direction: null });
      setMode('single');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async (id: string) => {
    try {
      const r = await director.deleteStyle(id);
      onStyles(r.styles);
      if (form.style === id) onChange({ style: 'auto', direction: null });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggleDim = (k: number, dim: StyleDimension) => {
    const blend = direction.blend.map((b, i) => (i !== k ? b : { ...b, dims: b.dims.includes(dim) ? b.dims.filter((d) => d !== dim) : [...b.dims, dim] })).filter((b) => b.dims.length);
    setDirection({ ...direction, blend });
  };

  return (
    <div className="field">
      <label>Dirección creativa</label>
      <div className="segmented" style={{ marginBottom: 10 }}>
        <button type="button" className={mode === 'auto' ? 'sel' : ''} onClick={() => switchMode('auto')}>Automática</button>
        <button type="button" className={mode === 'single' ? 'sel' : ''} onClick={() => switchMode('single')}>Un estilo</button>
        <button type="button" className={mode === 'mix' ? 'sel' : ''} onClick={() => switchMode('mix')}>Combinar</button>
      </div>

      {mode === 'auto' && (
        <div className="direction-auto">
          <p className="muted" style={{ marginTop: 0 }}>
            El Director analiza tema, audiencia, objetivo, tipo de información, tono, duración y material, y elige (o mezcla) estilos. No repite por inercia los últimos usados.
          </p>
          <button type="button" className="btn ghost" disabled={busy || form.prompt.trim().length < 8} onClick={propose}>
            {busy ? 'Analizando…' : proposal ? 'Volver a proponer' : 'Proponer dirección ahora'}
          </button>
          {proposal && (
            <div className="direction-proposal">
              {proposal.analysis && (
                <dl className="kv">
                  <dt>Tema</dt><dd>{proposal.analysis.topic}</dd>
                  <dt>Audiencia</dt><dd>{proposal.analysis.audience}</dd>
                  <dt>Objetivo</dt><dd>{proposal.analysis.goal}</dd>
                  <dt>Información</dt><dd>{proposal.analysis.infoType}</dd>
                  <dt>Tono</dt><dd>{proposal.analysis.tone}</dd>
                  <dt>Material</dt><dd>{proposal.analysis.material}</dd>
                </dl>
              )}
              <div className="options two">
                {[proposal.recommended, ...proposal.alternatives].map((d, i) => {
                  const sel = form.direction?.base === d.base && JSON.stringify(form.direction?.blend) === JSON.stringify(d.blend) && JSON.stringify(form.direction?.looks) === JSON.stringify(d.looks);
                  return (
                    <button key={i} type="button" className={`option ${sel ? 'sel' : ''}`} onClick={() => setDirection(d)}>
                      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                        <b style={{ margin: 0 }}>{d.name ?? name(d.base)}</b>
                        {i === 0 && <span className="tag">Recomendada</span>}
                      </div>
                      <span className="muted">
                        Base: {name(d.base)}
                        {d.blend.map((b) => ` · ${name(b.style)} (${b.dims.map((x) => opts.dimensions.find((o) => o.id === x)?.name ?? x).join(', ')})`).join('')}
                        {d.looks.length ? ` · looks: ${d.looks.map(name).join(', ')}` : ''}
                      </span>
                      {d.rationale && <span className="muted" style={{ display: 'block', marginTop: 6 }}>{d.rationale}</span>}
                    </button>
                  );
                })}
              </div>
              {proposal.recent.length > 0 && <p className="muted">Usados recientemente: {proposal.recent.map(name).join(', ')}.</p>}
            </div>
          )}
        </div>
      )}

      {mode === 'single' && (
        <div className="style-families">
          {families.map(([family, list]) => (
            <div key={family} className="style-family">
              <h4>{family}</h4>
              <div className="options two">
                {list.map((s) => (
                  <button key={s.id} type="button" className={`option ${form.style === s.id && !form.direction ? 'sel' : ''}`} onClick={() => onChange({ style: s.id, direction: null })}>
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                      <b style={{ margin: 0, fontFamily: s.look?.display, textTransform: s.look?.transform, letterSpacing: s.look ? `${s.look.tracking}em` : undefined }}>{s.name}</b>
                      {s.custom && (
                        <span className="tag" role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); remove(s.id); }}>Borrar</span>
                      )}
                    </div>
                    <span className="muted">{s.description}</span>
                    <span className="muted traits">Ritmo {PACE[s.traits.pace] ?? s.traits.pace} · {DENSITY[s.traits.density] ?? s.traits.density}{s.traits.depth === '3d' ? ' · 3D' : ''}{s.traits.texture !== 'none' ? ` · textura ${s.traits.texture}` : ''}</span>
                    {s.palette && (
                      <span className="swatches">
                        {[...new Set(['background', 'ink', 'primary', 'accent', 'secondary'].map((k) => s.palette![k]))].map((c) => (
                          <i key={c} style={{ background: c }} />
                        ))}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === 'mix' && (
        <div className="direction-mix">
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <span>Base</span>
            <select value={direction.base} onChange={(e) => setDirection({ ...direction, base: e.target.value, blend: direction.blend.filter((b) => b.style !== e.target.value) })}>
              {opts.styles.filter((s) => !s.custom).map((s) => (
                <option key={s.id} value={s.id}>{s.family} — {s.name}</option>
              ))}
            </select>
          </div>
          <p className="muted">La base decide la composición; de los otros estilos se toman dimensiones completas (no solo colores).</p>
          {direction.blend.map((b, k) => (
            <div key={k} className="blend-row">
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <span>Tomar de</span>
                <select value={b.style} onChange={(e) => setDirection({ ...direction, blend: direction.blend.map((x, i) => (i === k ? { ...x, style: e.target.value } : x)) })}>
                  {opts.styles.filter((s) => !s.custom && s.id !== direction.base).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <button type="button" className="btn ghost small" onClick={() => setDirection({ ...direction, blend: direction.blend.filter((_, i) => i !== k) })}>Quitar</button>
              </div>
              <div className="chips">
                {opts.dimensions.map((d) => (
                  <button key={d.id} type="button" className={`chip ${b.dims.includes(d.id) ? 'sel' : ''}`} onClick={() => toggleDim(k, d.id)}>{d.name}</button>
                ))}
              </div>
            </div>
          ))}
          {direction.blend.length < 2 && (
            <button type="button" className="btn ghost small" onClick={() => setDirection({ ...direction, blend: [...direction.blend, { style: opts.styles.find((s) => !s.custom && s.id !== direction.base)!.id, dims: ['typography'] }] })}>
              + Mezclar con otro estilo
            </button>
          )}
          <div style={{ marginTop: 12 }}>
            <span>Looks para escenas concretas</span>
            <p className="muted" style={{ margin: '2px 0 6px' }}>El storyboard podrá usarlos donde cambie la naturaleza del contenido (p. ej. una escena de datos dentro de un documental).</p>
            <div className="chips">
              {opts.styles.filter((s) => !s.custom && s.id !== direction.base).map((s) => {
                const on = direction.looks.includes(s.id);
                return (
                  <button key={s.id} type="button" className={`chip ${on ? 'sel' : ''}`} disabled={!on && direction.looks.length >= 3} onClick={() => setDirection({ ...direction, looks: on ? direction.looks.filter((x) => x !== s.id) : [...direction.looks, s.id] })}>
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <input type="text" placeholder="Nombre para guardarla (p. ej. Documental suizo)" value={saveName} onChange={(e) => setSaveName(e.target.value)} style={{ flex: 1 }} />
            <button type="button" className="btn ghost" disabled={saveName.trim().length < 2 || direction.looks.length > 0} title={direction.looks.length ? 'Los looks por escena se eligen en cada proyecto: quítalos para guardar la mezcla' : undefined} onClick={save}>
              Guardar dirección
            </button>
          </div>
        </div>
      )}
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
