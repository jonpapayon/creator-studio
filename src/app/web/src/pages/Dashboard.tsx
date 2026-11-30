import React, { useEffect, useState } from 'react';
import { api, director, fmtDuration, STAGES, subscribe, type DirectorState, type Health, type ProjectListItem } from '../api';

const STATUS: Record<ProjectListItem['status'], string> = { queued: 'En cola', processing: 'Procesando', done: 'Terminado', failed: 'Error' };

export function Dashboard() {
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [generated, setGenerated] = useState<DirectorState[]>([]);
  const load = () => {
    api.projects().then(setProjects).catch(() => setProjects([]));
    director.projects().then(setGenerated).catch(() => setGenerated([]));
  };
  useEffect(() => {
    load();
    api.health().then(setHealth).catch(() => null);
    return subscribe((e) => {
      if (e.type === 'stage-done' || e.type === 'project-done' || e.type === 'project-failed' || e.type === 'queue') load();
      if (e.type === 'director' && (e.kind === 'done' || e.kind === 'failed')) load();
    });
  }, []);
  const done = projects?.filter((p) => p.status === 'done') ?? [];
  const active = projects?.filter((p) => p.status === 'processing' || p.status === 'queued') ?? [];
  const failed = projects?.filter((p) => p.status === 'failed') ?? [];

  return (
    <>
      <h1>Tus videos</h1>
      <p className="sub">Graba con tu teléfono, suelta el archivo y recibe el video editado.</p>
      {health && (
        <div className="health" style={{ marginBottom: 18 }}>
          <span className={`pill ${health.whisper ? 'done' : 'failed'}`}>Whisper {health.whisperModel}</span>
          <span className={`pill ${health.stock ? 'done' : 'queued'}`}>{health.stockProvider === 'pexels' ? 'Pexels' : 'Pixabay'} {health.stock ? 'conectado' : 'sin API key'}</span>
          <span className={`pill ${health.faceDetector ? 'done' : 'queued'}`}>Detección de rostro</span>
          <span className={`pill ${health.musicTracks ? 'done' : 'queued'}`}>{health.musicTracks} pista(s) de música</span>
        </div>
      )}
      <div className="stats">
        <div className="stat"><b>{done.length}</b><span className="muted">terminados</span></div>
        <div className="stat"><b>{active.length}</b><span className="muted">en proceso</span></div>
        <div className="stat"><b>{failed.length}</b><span className="muted">con errores</span></div>
      </div>

      <h2>Generados con AI Video Director</h2>
      {generated.length === 0 ? (
        <div className="card row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Crea un video explicativo completo a partir de una idea, sin grabar.</span>
          <a className="btn gold" href="#/director">Probar AI Video Director</a>
        </div>
      ) : (
        <div className="grid">
          {generated.slice(0, 6).map((g) => (
            <a key={g.id} className="card link" href={`#/director/${g.id}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h3>{g.title}</h3>
                <span className={`pill ${g.status}`}>{STATUS[g.status]}</span>
              </div>
              <div className="muted">{new Date(g.createdAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div>
              {g.result && <div className="muted" style={{ marginTop: 8 }}>{fmtDuration(g.result.durationSec)} · {g.result.width}×{g.result.height}</div>}
              {g.status === 'processing' && <div className="muted" style={{ marginTop: 8 }}>{g.detail}</div>}
              {g.error && <div className="warn">{g.error.slice(0, 120)}</div>}
            </a>
          ))}
        </div>
      )}

      <h2>Proyectos recientes</h2>
      {projects === null && <p className="muted">Cargando…</p>}
      {projects?.length === 0 && (
        <div className="card">
          <h3>Aún no hay proyectos</h3>
          <p className="muted">Crea uno nuevo o copia un video en <code>videos/pendientes</code> con el modo watch activo.</p>
          <a className="btn gold" href="#/nuevo">Crear el primero</a>
        </div>
      )}
      <div className="grid">
        {projects?.map((p) => {
          const running = STAGES.find((s) => p.stages[s.id]?.status === 'running');
          return (
            <a key={p.id} className="card link" href={`#/proyecto/${p.id}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h3>{p.name}</h3>
                <span className={`pill ${p.status}`}>{STATUS[p.status]}</span>
              </div>
              <div className="muted">{new Date(p.createdAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div>
              {p.result && <div className="muted" style={{ marginTop: 8 }}>{fmtDuration(p.result.durationSec)} · {p.result.width}×{p.result.height}</div>}
              {running && <div className="muted" style={{ marginTop: 8 }}>Etapa: {running.label}</div>}
              {p.error && <div className="warn">{p.error.slice(0, 120)}</div>}
            </a>
          );
        })}
      </div>
    </>
  );
}
