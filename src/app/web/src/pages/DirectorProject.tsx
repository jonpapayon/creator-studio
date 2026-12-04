import React, { useCallback, useEffect, useState } from 'react';
import { director, fmtDuration, fmtSize, subscribe, type DirectorDetail, type DirectorScene } from '../api';
import { COMPOSITION_LABELS } from '../../../../shared/storyboard';
import { StoryboardEditor } from './StoryboardEditor';
import { QualityPanel } from './QualityPanel';

/** Etapas del Director con su tramo de progreso (coinciden con las que publica el pipeline). */
const STEPS: Array<{ label: string; from: number; to: number }> = [
  { label: 'Creative Director: objetivo, audiencia y gancho', from: 0, to: 0.08 },
  { label: 'Guion', from: 0.08, to: 0.15 },
  { label: 'Storyboard y validación', from: 0.15, to: 0.22 },
  { label: 'Voz', from: 0.22, to: 0.4 },
  { label: 'Sincronización de subtítulos', from: 0.4, to: 0.53 },
  { label: 'Recursos visuales', from: 0.53, to: 0.56 },
  { label: 'Render de motion graphics', from: 0.56, to: 0.985 },
  { label: 'Mezcla, exportación y verificación', from: 0.985, to: 1.001 },
];

const COMPOSITION_LABEL = COMPOSITION_LABELS;
const TRANSITION_LABEL: Record<string, string> = { cut: 'corte', fade: 'fundido', 'slide-up': 'deslizamiento', wipe: 'barrido', zoom: 'zoom' };
const STATUS: Record<string, string> = { queued: 'En cola', processing: 'Generando', done: 'Terminado', failed: 'Error' };
const ASPECT: Record<string, string> = { '9:16': '9 / 16', '1:1': '1 / 1', '16:9': '16 / 9' };
const INTENSITY: Record<string, string> = { low: 'sutil', medium: 'equilibrada', high: 'enérgica' };

export function DirectorProject({ id }: { id: string }) {
  const [d, setD] = useState<DirectorDetail | null>(null);
  // Nombres legibles de las voces (la petición guarda solo el id del proveedor)
  const [voiceNames, setVoiceNames] = useState<Record<string, string>>({});
  useEffect(() => {
    director.voices().then((r) => setVoiceNames(Object.fromEntries(r.voices.map((v) => [v.id, v.name])))).catch(() => null);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ progress: number; detail: string } | null>(null);
  const [logs, setLogs] = useState<Array<{ level: string; message: string }>>([]);

  const load = useCallback(() => director.project(id).then(setD).catch((e) => setError(e.message)), [id]);

  useEffect(() => {
    load();
    return subscribe((e) => {
      if (e.type === 'queue') return void load();
      if (e.type !== 'director' || e.projectId !== id) return;
      if (e.kind === 'progress') {
        setLive((prev) => {
          // Al terminar el storyboard se recarga para mostrar las escenas
          if (prev && prev.progress < 0.22 && (e.progress ?? 0) >= 0.22) load();
          return { progress: e.progress ?? 0, detail: e.detail ?? '' };
        });
      }
      if (e.kind === 'log' && e.message) setLogs((l) => [...l.slice(-30), { level: e.level ?? 'info', message: e.message! }]);
      if (e.kind === 'done' || e.kind === 'failed') {
        setLive(null);
        load();
      }
    });
  }, [id, load]);

  if (error) return <div className="error">{error}</div>;
  if (!d) return <p className="muted">Cargando…</p>;
  const { state, request, brief, storyboard } = d;
  const progress = live?.progress ?? state.progress;
  const detail = live?.detail ?? state.detail;
  const active = state.status === 'processing' || state.status === 'queued';

  const run = async () => {
    setLogs([]);
    setLive(null);
    try {
      await director.run(id);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>{storyboard?.title ?? state.title}</h1>
          <p className="sub">
            {request.format} · {request.durationSec} s · {request.language === 'es' ? 'español' : 'inglés'} · voz {request.voice ? voiceNames[request.voice] ?? request.voice : 'predeterminada'} · animación {INTENSITY[request.intensity]}
          </p>
        </div>
        <div className="row">
          <span className={`pill ${state.status}`}>{STATUS[state.status]}</span>
          <a className="btn ghost" href="#/director">+ Otro video</a>
        </div>
      </div>

      {active && (
        <section className="card" style={{ marginBottom: 26 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>{state.status === 'queued' ? 'Esperando turno en la cola' : detail}</b>
            <span className="muted">{Math.round(progress * 100)}%</span>
          </div>
          <div className="bar"><div style={{ width: `${progress * 100}%` }} /></div>
          <ul className="stages compact">
            {STEPS.map((s) => {
              const st = state.status === 'queued' ? 'pending' : progress >= s.to ? 'done' : progress >= s.from ? 'running' : 'pending';
              return (
                <li key={s.label}>
                  <span className={`dot ${st}`}>{st === 'done' ? '✓' : ''}</span>
                  <span className={st === 'pending' ? 'muted' : ''}>{s.label}</span>
                  <span />
                </li>
              );
            })}
          </ul>
          {logs.length > 0 && (
            <div className="log">
              {logs.slice(-8).map((l, i) => (
                <div key={i} className={l.level === 'warn' ? 'warn' : 'muted'}>{l.level === 'warn' ? '⚠ ' : ''}{l.message}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {state.status === 'failed' && (
        <div className="error" style={{ marginBottom: 20 }}>
          {state.error ?? 'El proceso falló.'}
          <div style={{ marginTop: 10 }}>
            <button className="btn" onClick={run}>Reintentar</button>
            <span className="muted" style={{ marginLeft: 10 }}>Se reutiliza lo ya generado (brief, guion, storyboard).</span>
          </div>
        </div>
      )}

      {state.status === 'done' && state.result && (
        <section className="result" style={{ marginBottom: 30, gridTemplateColumns: request.format === '16:9' ? '1fr' : '340px 1fr' }}>
          <video className="player" style={{ aspectRatio: ASPECT[request.format] }} src={`/api/director/projects/${id}/video?t=${encodeURIComponent(state.result.finishedAt)}#t=1.8`} controls playsInline />
          <div>
            <div className="stats">
              <div className="stat"><b>{fmtDuration(state.result.durationSec)}</b><span className="muted">duración</span></div>
              <div className="stat"><b>{state.result.width}×{state.result.height}</b><span className="muted">30 fps</span></div>
              <div className="stat"><b>{fmtSize(state.result.sizeBytes)}</b><span className="muted">H.264 · AAC</span></div>
            </div>
            <div className="row" style={{ margin: '18px 0' }}>
              <a className="btn gold" href={`/api/director/projects/${id}/download`}>Descargar MP4</a>
              <a className="btn ghost" href={`/api/director/projects/${id}/srt`}>Subtítulos .srt</a>
              <button className="btn ghost" onClick={() => director.openFolder(id)}>Abrir carpeta</button>
              <button className="btn ghost" onClick={run} title="Vuelve a renderizar con el storyboard actual, sin llamar a la IA">Volver a renderizar</button>
              <button className="btn ghost" onClick={() => director.run(id, true).then(load)} title="Render rápido con una voz local veloz para revisar ritmo y visuales; no sustituye al video final">Borrador rápido</button>
              <a className="btn ghost" href={`#/director/${id}/narracion`} title="Escuchar, editar, dirigir y regenerar la narración frase a frase">Editor de narración</a>
              <a className="btn ghost" href={`#/voces?project=${id}`} title="Cambiar voz o interpretación y regenerar solo la narración">Voz y dirección</a>
            </div>
            {state.draft && (
              <details style={{ margin: '12px 0' }}>
                <summary>Borrador ({fmtDuration(state.draft.durationSec)} · voz {voiceNames[state.draft.voice] ?? state.draft.voice})</summary>
                <video className="player" style={{ aspectRatio: ASPECT[request.format], maxWidth: 260, marginTop: 8 }} src={`/api/director/projects/${id}/draft-video?t=${encodeURIComponent(state.draft.finishedAt)}`} controls playsInline />
              </details>
            )}
            {d.report?.music && (
              <p className="muted">Música: {d.report.music.source === "none" ? "sin música" : d.report.music.title}</p>
            )}
            {d.quality && <QualityPanel report={d.quality} />}
            {state.warnings.length > 0 && (
              <>
                <h2>Avisos</h2>
                {state.warnings.map((w) => <div key={w} className="warn">⚠ {w}</div>)}
              </>
            )}
            {d.concept?.chosen && (
              <>
                <h2>Concepto{d.concept.source === 'auto' ? ' (recomendado por el Director)' : ''}</h2>
                <dl className="summary">
                  <dt>Idea</dt><dd>{d.concept.chosen.title}</dd>
                  <dt>Metáfora</dt><dd>{d.concept.chosen.metaphor}</dd>
                  <dt>Motivo</dt><dd>{d.concept.chosen.visualMotif}</dd>
                  <dt>Arco</dt><dd>{d.concept.chosen.arc}</dd>
                </dl>
              </>
            )}
            {brief && (
              <>
                <h2>Brief creativo</h2>
                <dl className="summary">
                  <dt>Objetivo</dt><dd>{brief.objective}</dd>
                  <dt>Audiencia</dt><dd>{brief.audience}</dd>
                  <dt>Mensaje</dt><dd>{brief.keyMessage}</dd>
                  <dt>Tono</dt><dd>{brief.tone}</dd>
                </dl>
              </>
            )}
          </div>
        </section>
      )}

      {storyboard && !active && (
        <>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2>Storyboard · editor</h2>
            {state.lastRender && state.status === 'done' && (
              <span className="muted">
                Último render: {state.lastRender.rendered} de {state.lastRender.total} escenas renderizadas
                {state.lastRender.total > state.lastRender.rendered ? `, ${state.lastRender.total - state.lastRender.rendered} reutilizadas` : ''}
              </span>
            )}
          </div>
          {state.edited && <div className="warn" style={{ marginBottom: 12 }}>⚠ Hay cambios guardados que aún no están en el video: pulsa «Renderizar cambios».</div>}
          <StoryboardEditor key={state.updatedAt.slice(0, 16) + storyboard.scenes.length} id={id} initial={storyboard} format={request.format} language={request.language} onRendering={load} />
        </>
      )}

      {storyboard && active && (
        <>
          <h2>Storyboard · {storyboard.scenes.length} escenas</h2>
          <div className="scenes">
            {storyboard.scenes.map((s, i) => (
              <article key={s.id} className="scene">
                <header>
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="tag">{COMPOSITION_LABEL[s.composition]}</span>
                  <span className="muted">{i === 0 ? 'entrada' : TRANSITION_LABEL[s.transition] ?? s.transition}</span>
                </header>
                <h3>{s.onScreenText}</h3>
                <p className="narration">“{s.narration}”</p>
              </article>
            ))}
          </div>
        </>
      )}

      {!storyboard && !active && state.status !== 'failed' && <p className="muted">Sin storyboard todavía.</p>}
      <p className="muted" style={{ marginTop: 26 }}>Prompt: {request.prompt}</p>
    </>
  );
}
