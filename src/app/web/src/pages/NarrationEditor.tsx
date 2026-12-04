import React, { useCallback, useEffect, useRef, useState } from 'react';
import { director, type NarrationData, type NarrationSegmentView, type Pronunciation, type PronunciationCheck, type SegmentOverride } from '../api';
import { ROLE_LABELS } from '../../../../shared/narration';
import { EMOTIONS, presetById, type Emotion } from '../../../../shared/voice-direction';

type SegStatus = { busy?: boolean; error?: string; check?: PronunciationCheck | null };

/**
 * Editor de narración por frases: cada frase se escucha, edita, dirige y regenera por separado (las demás
 * no se tocan ni se vuelven a cobrar). El audio que se oye aquí es exactamente el que entra al video.
 */
export function NarrationEditor({ id }: { id: string }) {
  const [data, setData] = useState<NarrationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, SegStatus>>({});
  const [paidOk, setPaidOk] = useState(false);
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  const [full, setFull] = useState<{ url: string; busy?: boolean; error?: string } | null>(null);
  const [lexicon, setLexicon] = useState<Pronunciation[]>([]);
  const [lexDirty, setLexDirty] = useState(false);
  const stopBatch = useRef(false);

  const load = useCallback(
    () =>
      director
        .narration(id)
        .then((d) => {
          setData(d);
          setPaidOk((v) => v || d.allowPaid);
          if (!lexDirty) setLexicon(d.pronunciations);
          if (d.full) setFull((f) => (f?.busy ? f : { url: d.full! }));
        })
        .catch((e) => setError(e.message)),
    [id, lexDirty],
  );
  useEffect(() => {
    load();
  }, [load]);

  const keyOf = (s: { sceneId: string; pos: number }) => `${s.sceneId}:${s.pos}`;
  const paid = Boolean(data?.voiceEntry?.paid);

  /** Edita/regenera una frase y sustituye solo esa en la lista. */
  const act = async (s: NarrationSegmentView, body: { text?: string; override?: SegmentOverride; newTake?: boolean; take?: number; render?: boolean }) => {
    const k = keyOf(s);
    setStatus((st) => ({ ...st, [k]: { busy: true } }));
    try {
      const r = await director.narrationSegment(id, { sceneId: s.sceneId, pos: s.pos, allowPaid: paidOk, ...body });
      setStatus((st) => ({ ...st, [k]: { check: r.check } }));
      setFull(null);
      await load();
      return true;
    } catch (e) {
      setStatus((st) => ({ ...st, [k]: { error: (e as Error).message } }));
      return false;
    }
  };

  /** Genera las frases que faltan una a una (estado visible por frase; se puede detener). */
  const generateMissing = async () => {
    if (!data) return;
    const todo = data.segments.filter((s) => !s.ready);
    stopBatch.current = false;
    setBatch({ done: 0, total: todo.length });
    for (const [i, s] of todo.entries()) {
      if (stopBatch.current) break;
      const ok = await act(s, {});
      setBatch({ done: i + 1, total: todo.length });
      if (!ok) break; // sin reintentos ni otra voz: el error queda a la vista en su frase
    }
    setBatch(null);
  };

  const buildFull = async () => {
    setFull({ url: '', busy: true });
    try {
      const r = await director.narrationFull(id);
      setFull({ url: r.audio });
    } catch (e) {
      setFull({ url: '', error: (e as Error).message });
    }
  };

  const saveLexicon = async () => {
    if (!data) return;
    try {
      await director.regenerateNarration(id, { voice: data.voice, voiceSpeed: data.speed, voiceStyle: data.style, allowPaid: data.allowPaid, render: false, pronunciations: lexicon.filter((p) => p.from.trim() && p.to.trim()) });
      setLexDirty(false);
      setFull(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (error && !data) return <div className="error">{error}</div>;
  if (!data) return <p className="muted">Cargando narración…</p>;

  const scenes = [...new Set(data.segments.map((s) => s.sceneId))];
  const ready = data.segments.filter((s) => s.ready).length;
  const preset = presetById(data.style.preset);
  const voiceOk = data.voiceEntry?.available !== false;

  return (
    <div className="narr-editor">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Narración</h1>
        <div className="row">
          <a className="btn ghost" href={`#/voces?project=${id}`}>Cambiar voz y dirección</a>
          <a className="btn ghost" href={`#/director/${id}`}>← Proyecto</a>
        </div>
      </div>
      <p className="muted">
        Voz <b>{data.voiceEntry?.name ?? data.voice}</b> · {preset ? `preset «${preset.name}»` : 'dirección personalizada'} · velocidad ×{data.speed.toFixed(2)} ·{' '}
        {paid ? <span className="vs-cost">de pago</span> : <span className="ok-text">gratis (local)</span>}
      </p>
      {!voiceOk && <div className="error">Esta voz no está disponible: {data.voiceEntry?.reason}</div>}
      {data.busy && <div className="warn">El proyecto se está renderizando: la edición se habilita al terminar.</div>}

      <div className="narr-bar">
        <div>
          <b>
            {ready}/{data.segments.length}
          </b>{' '}
          frases listas
          {data.missing.count > 0 && data.missing.cost && (
            <span className="vs-cost">
              {' '}
              · faltan {data.missing.chars} caracteres ≈ {data.missing.cost.credits !== null ? `${data.missing.cost.credits} créditos · ` : ''}US${data.missing.cost.usd.toFixed(3)}
            </span>
          )}
          {data.totalCost && <span className="muted"> · narración completa ≈ {data.totalCost.credits !== null ? `${data.totalCost.credits} créditos` : `US$${data.totalCost.usd.toFixed(3)}`}</span>}
        </div>
        <div className="row">
          {paid && (
            <label className="toggle">
              <input type="checkbox" checked={paidOk} onChange={(e) => setPaidOk(e.target.checked)} />
              <span>Acepto el coste</span>
            </label>
          )}
          {batch ? (
            <button className="btn ghost" onClick={() => (stopBatch.current = true)}>
              Detener ({batch.done}/{batch.total})
            </button>
          ) : (
            <button className="btn gold" disabled={!data.missing.count || data.busy || !voiceOk || (paid && !paidOk)} onClick={generateMissing}>
              {data.missing.count ? `Generar las ${data.missing.count} que faltan` : "Todo generado"}
            </button>
          )}
          <button className="btn" disabled={data.missing.count > 0 || full?.busy} onClick={buildFull} title={data.missing.count ? 'Genera primero todas las frases' : ''}>
            ▶ Narración completa
          </button>
        </div>
      </div>
      {full?.busy && <p className="muted">Uniendo frases…</p>}
      {full?.error && <div className="error">{full.error}</div>}
      {full?.url && <audio controls src={full.url} style={{ width: '100%', marginBottom: 12 }} />}
      <p className="muted small">
        Lo que oyes aquí es el audio final que usa el video (mismas frases, pausas y nivel). Al renderizar, las frases ya generadas se reutilizan sin volver a sintetizarlas.{' '}
        {data.provider.capabilities.verify && 'Cada frase nueva se transcribe con whisper para avisar de palabras perdidas.'}
      </p>

      <details className="narr-lexicon" open={lexicon.length > 0}>
        <summary>
          Diccionario de pronunciación ({lexicon.length}) <span className="muted">· cómo decir marcas, nombres o siglas; los subtítulos no cambian</span>
        </summary>
        {lexicon.map((p, i) => (
          <div key={i} className="row lex-row">
            <input value={p.from} placeholder="Escrito" onChange={(e) => (setLexicon(lexicon.map((x, k) => (k === i ? { ...x, from: e.target.value } : x))), setLexDirty(true))} />
            <span>→</span>
            <input value={p.to} placeholder="Se dice" onChange={(e) => (setLexicon(lexicon.map((x, k) => (k === i ? { ...x, to: e.target.value } : x))), setLexDirty(true))} />
            <button className="btn ghost sm" onClick={() => (setLexicon(lexicon.filter((_, k) => k !== i)), setLexDirty(true))}>
              ✕
            </button>
          </div>
        ))}
        <div className="row">
          <button className="btn ghost sm" onClick={() => (setLexicon([...lexicon, { from: '', to: '' }]), setLexDirty(true))}>
            + Añadir
          </button>
          {lexDirty && (
            <button className="btn sm" onClick={saveLexicon}>
              Guardar diccionario
            </button>
          )}
          {lexDirty && <span className="muted small">Las frases afectadas pasarán a «pendiente».</span>}
        </div>
      </details>

      {scenes.map((sceneId) => (
        <section key={sceneId} className="narr-scene">
          <h2>Escena {sceneId.slice(1)}</h2>
          {data.segments
            .filter((s) => s.sceneId === sceneId)
            .map((s) => (
              <SegmentRow
                key={keyOf(s)}
                s={s}
                st={status[keyOf(s)] ?? {}}
                disabled={data.busy || !voiceOk || (paid && !paidOk)}
                paidBlocked={paid && !paidOk}
                canEmotion={data.provider.capabilities.instructions}
                onAct={(body) => act(s, body)}
                onAddLexicon={(from, to) => {
                  setLexicon([...lexicon, { from, to }]);
                  setLexDirty(true);
                }}
              />
            ))}
        </section>
      ))}
    </div>
  );
}

function SegmentRow({
  s,
  st,
  disabled,
  paidBlocked,
  canEmotion,
  onAct,
  onAddLexicon,
}: {
  s: NarrationSegmentView;
  st: SegStatus;
  disabled: boolean;
  paidBlocked: boolean;
  canEmotion: boolean;
  onAct: (body: { text?: string; override?: SegmentOverride; newTake?: boolean; take?: number; render?: boolean }) => Promise<boolean>;
  onAddLexicon: (from: string, to: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(s.text);
  const [dir, setDir] = useState(false);
  const [ov, setOv] = useState<SegmentOverride>(s.override ?? {});
  const [pron, setPron] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => {
    setText(s.text);
    setOv(s.override ?? {});
  }, [s.text, s.override]);

  const words = s.text.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}%]/gu, '')).filter(Boolean);
  const emph = ov.emphasis ?? s.emphasis;
  const toggleWord = (w: string) => setOv({ ...ov, emphasis: emph.includes(w) ? emph.filter((x) => x !== w) : [...emph, w].slice(-4) });
  const prev = s.history.filter((h) => h.key !== s.key).slice(-1)[0];
  const state = st.busy ? 'generando' : st.error ? 'error' : s.ready ? 'lista' : 'pendiente';

  return (
    <div className={`narr-seg ${state}`}>
      <div className="row narr-seg-head">
        <span className={`tag role-${s.role}`}>{ROLE_LABELS[s.role]}</span>
        <span className={`narr-state ${state}`}>{state === 'generando' ? 'Generando…' : state === 'error' ? 'Error' : state === 'lista' ? `Lista · ${s.durationSec?.toFixed(1)} s` : 'Pendiente'}</span>
        <span className="muted small">
          toma {s.take + 1} · ritmo ×{s.rate} · pausa {s.pauseAfterMs} ms{s.emotion ? ` · ${EMOTIONS[s.emotion as Emotion]}` : ''}
        </span>
      </div>

      {editing ? (
        <div>
          <textarea className="prompt" style={{ minHeight: 60 }} value={text} maxLength={320} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="btn sm" disabled={disabled || st.busy} onClick={async () => (await onAct({ text })) && setEditing(false)}>
              Guardar y regenerar
            </button>
            <button className="btn ghost sm" disabled={st.busy} onClick={async () => (await onAct({ text, render: false })) && setEditing(false)}>
              Solo guardar texto
            </button>
            <button className="btn ghost sm" onClick={() => (setEditing(false), setText(s.text))}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <p className="narr-text">
          {s.text.split(/(\s+)/).map((part, i) => {
            const w = part.replace(/[^\p{L}\p{N}%]/gu, '');
            return s.emphasis.includes(w) && w ? (
              <b key={i} className="emph">
                {part}
              </b>
            ) : (
              <React.Fragment key={i}>{part}</React.Fragment>
            );
          })}
          {s.spoken !== s.text && <span className="muted small"> · se dice: «{s.spoken}»</span>}
        </p>
      )}

      {s.audio && <audio controls preload="none" src={s.audio} className="narr-audio" />}
      {st.error && <div className="error">{st.error}</div>}
      {st.check && (
        <div className={st.check.missing.length ? 'warn small' : 'ok-text small'}>
          {st.check.missing.length ? (
            <>
              ⚠ whisper no oyó: <b>{st.check.missing.join(', ')}</b> · oyó «{st.check.heard}». Prueba otra toma o corrige la pronunciación.
            </>
          ) : (
            <>✓ whisper oyó todas las palabras: «{st.check.heard}»</>
          )}
        </div>
      )}

      <div className="row narr-actions">
        <button className="btn sm" disabled={disabled || st.busy || s.ready} onClick={() => onAct({})} title={paidBlocked ? 'Acepta el coste arriba' : ''}>
          Generar
        </button>
        <button className="btn ghost sm" disabled={disabled || st.busy} onClick={() => onAct({ newTake: true })}>
          ↻ Otra toma
        </button>
        <button className="btn ghost sm" disabled={st.busy} onClick={() => setEditing(true)}>
          Editar texto
        </button>
        <button className={`btn ghost sm ${dir ? 'sel' : ''}`} onClick={() => setDir(!dir)}>
          Dirección
        </button>
        <button className="btn ghost sm" onClick={() => setPron(pron ? null : { from: '', to: '' })}>
          Pronunciación
        </button>
      </div>

      {dir && (
        <div className="narr-dir">
          <div className="field">
            <label>Énfasis (toca las palabras)</label>
            <div className="chips">
              {words.map((w, i) => (
                <button key={i} className={`chip ${emph.includes(w) ? 'sel' : ''}`} onClick={() => toggleWord(w)}>
                  {w}
                </button>
              ))}
            </div>
          </div>
          {canEmotion && (
            <div className="field">
              <label>Emoción de esta frase</label>
              <select value={ov.emotion ?? ''} onChange={(e) => setOv({ ...ov, emotion: (e.target.value || null) as SegmentOverride['emotion'] })}>
                <option value="">La de la dirección general</option>
                {Object.entries(EMOTIONS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Range label="Energía" value={ov.energy ?? s.energy} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setOv({ ...ov, energy: v })} />
          <Range label="Ritmo" value={ov.rate ?? s.rate} min={0.85} max={1.15} step={0.01} fmt={(v) => `×${v.toFixed(2)}`} onChange={(v) => setOv({ ...ov, rate: v })} />
          <Range label="Pausa después" value={ov.pauseAfterMs ?? s.pauseAfterMs} min={0} max={2000} step={20} fmt={(v) => `${v} ms`} onChange={(v) => setOv({ ...ov, pauseAfterMs: v })} />
          <p className="muted small">Para una pausa dentro de la frase, escribe «…» en el texto. La pausa después no requiere regenerar.</p>
          <div className="row">
            <button className="btn sm" disabled={disabled || st.busy} onClick={() => onAct({ override: ov })}>
              Aplicar y regenerar
            </button>
            <button className="btn ghost sm" disabled={st.busy} onClick={() => onAct({ override: { emphasis: null, emotion: null, energy: null, rate: null, pauseAfterMs: null } })}>
              Volver a la dirección automática
            </button>
          </div>
        </div>
      )}

      {pron && (
        <div className="narr-dir row">
          <select value={pron.from} onChange={(e) => setPron({ ...pron, from: e.target.value })}>
            <option value="">Palabra…</option>
            {[...new Set(words)].map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <span>se dice</span>
          <input value={pron.to} placeholder="p. ej. Uéb Uísards" onChange={(e) => setPron({ ...pron, to: e.target.value })} />
          <button className="btn sm" disabled={!pron.from || !pron.to.trim()} onClick={() => (onAddLexicon(pron.from, pron.to.trim()), setPron(null))}>
            Añadir al diccionario
          </button>
        </div>
      )}

      {s.history.length > 1 && (
        <details className="narr-history">
          <summary>
            Tomas anteriores ({s.history.length - 1}){prev ? ' · comparar antes/después' : ''}
          </summary>
          {prev && s.audio && (
            <div className="ab">
              <div>
                <span className="muted small">Antes (toma {prev.take + 1})</span>
                <audio controls preload="none" src={prev.audio} />
              </div>
              <div>
                <span className="muted small">Ahora (toma {s.take + 1})</span>
                <audio controls preload="none" src={s.audio} />
              </div>
            </div>
          )}
          {s.history
            .filter((h) => h.key !== s.key)
            .reverse()
            .map((h) => (
              <div key={h.key} className="row hist-row">
                <audio controls preload="none" src={h.audio} />
                <span className="muted small">
                  toma {h.take + 1} · {new Date(h.at).toLocaleString()} {h.text !== s.text ? `· «${h.text.slice(0, 50)}…»` : ''}
                </span>
                {h.text === s.text && (
                  <button className="btn ghost sm" disabled={st.busy} onClick={() => onAct({ take: h.take })}>
                    Usar esta
                  </button>
                )}
              </div>
            ))}
        </details>
      )}
    </div>
  );
}

const Range: React.FC<{ label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }> = ({ label, value, min, max, step, fmt, onChange }) => (
  <div className="slider">
    <span className="muted">{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    <b>{fmt(value)}</b>
  </div>
);
