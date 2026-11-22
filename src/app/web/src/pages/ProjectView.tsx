import React, { useCallback, useEffect, useState } from 'react';
import { api, fmtDuration, fmtSize, STAGES, subscribe, type ProjectDetail, type StageName } from '../api';

export function ProjectView({ id }: { id: string }) {
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, { progress: number; detail: string }>>({});
  const [logs, setLogs] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => api.project(id).then((d) => { setP(d); setLive((l) => ({ ...d.progress, ...l })); }).catch((e) => setError(e.message)), [id]);

  useEffect(() => {
    load();
    return subscribe((e) => {
      if (!('projectId' in e) || e.projectId !== id) return;
      if (e.type === 'progress') setLive((l) => ({ ...l, [e.stage]: { progress: e.progress, detail: e.detail } }));
      if (e.type === 'log') setLogs((l) => [...l.slice(-40), `${e.level === 'warn' ? '⚠ ' : ''}${e.message}`]);
      if (e.type === 'stage-start' || e.type === 'stage-done' || e.type === 'stage-error' || e.type === 'project-done' || e.type === 'project-failed') load();
    });
  }, [id, load]);

  if (error) return <div className="error">{error}</div>;
  if (!p) return <p className="muted">Cargando…</p>;

  const reprocess = async (from: StageName) => {
    setLive({});
    setLogs([]);
    await api.reprocess(id, from);
    load();
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{p.name}</h1>
          <p className="sub">{p.sources.length} toma(s) · subtítulos {p.settings.subtitles.style} · perfil {p.settings.output.profile}</p>
        </div>
        <a className="btn ghost" href="#/">← Proyectos</a>
      </div>

      {p.result && p.status === 'done' && (
        <section className="result" style={{ marginBottom: 30 }}>
          <video className="player" src={`/api/projects/${id}/video?t=${encodeURIComponent(p.result.finishedAt)}`} controls playsInline />
          <div>
            <div className="stats">
              <div className="stat"><b>{fmtDuration(p.result.durationSec)}</b><span className="muted">duración</span></div>
              <div className="stat"><b>{p.result.width}×{p.result.height}</b><span className="muted">{p.result.fps} fps</span></div>
              <div className="stat"><b>{fmtSize(p.result.sizeBytes)}</b><span className="muted">H.264 · AAC</span></div>
            </div>
            <div className="row" style={{ margin: '18px 0' }}>
              <button className="btn" onClick={() => api.openFolder(id)}>Abrir carpeta de exportación</button>
              <a className="btn ghost" href={`/api/projects/${id}/credits`} target="_blank" rel="noreferrer">Créditos</a>
              <button className="btn ghost" onClick={() => reprocess('editorial')}>Volver a procesar</button>
            </div>
            {p.edlSummary && (
              <p className="muted">
                Edición: {p.edlSummary.removed} cortes · {p.edlSummary.camera} movimientos de cámara · {p.edlSummary.broll} B-roll · {p.edlSummary.graphics} gráficos · {p.edlSummary.subtitles} subtítulos
              </p>
            )}
            {p.description && (
              <>
                <h2>Descripción sugerida</h2>
                <pre className="desc">{p.description}</pre>
                <div style={{ marginTop: 10 }}>
                  <button className="btn ghost" onClick={() => { navigator.clipboard.writeText(p.description ?? ''); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copiado ✓' : 'Copiar descripción'}</button>
                </div>
              </>
            )}
            {p.credits.length > 0 && (
              <>
                <h2>Créditos</h2>
                <ul className="files">
                  {p.credits.map((c) => (
                    <li key={c.provider + c.assetId}>
                      <span>{c.kind === 'music' ? 'Música' : c.kind === 'video' ? 'Video' : 'Foto'}: {c.author}</span>
                      <a className="muted" href={c.sourceUrl} target="_blank" rel="noreferrer">{c.provider === 'pexels' ? 'Pexels' : c.provider === 'pixabay' ? 'Pixabay' : 'Fuente'}</a>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
      )}

      <h2>Procesamiento</h2>
      {p.error && <div className="error" style={{ marginBottom: 12 }}>{p.error}</div>}
      <ul className="stages">
        {STAGES.map((s) => {
          const st = p.stages[s.id];
          const status = st?.status ?? 'pending';
          const lp = live[s.id];
          return (
            <li key={s.id}>
              <span className={`dot ${status}`}>{status === 'done' ? '✓' : status === 'failed' ? '!' : status === 'skipped' ? '–' : ''}</span>
              <div>
                <b>{s.label}</b>
                {status === 'running' && lp && (
                  <>
                    <div className="muted">{lp.detail}</div>
                    <div className="bar"><div style={{ width: `${lp.progress * 100}%` }} /></div>
                  </>
                )}
                {status === 'running' && !lp && <div className="muted">En curso…</div>}
                {st?.message && status !== 'running' && <div className="muted">{st.message}</div>}
                {st?.warnings?.slice(0, 3).map((w) => <div key={w} className="warn">⚠ {w}</div>)}
              </div>
              <span className="muted">
                {status === 'running' && lp ? `${Math.round(lp.progress * 100)}%` : status === 'failed' ? <button className="btn ghost" onClick={() => reprocess(s.id)}>Reintentar</button> : ''}
              </span>
            </li>
          );
        })}
      </ul>
      {logs.length > 0 && p.status !== 'done' && (
        <>
          <h2>Actividad</h2>
          <div className="card" style={{ fontSize: 13, lineHeight: 1.7 }}>{logs.slice(-12).map((l, i) => <div key={i}>{l}</div>)}</div>
        </>
      )}
    </>
  );
}
