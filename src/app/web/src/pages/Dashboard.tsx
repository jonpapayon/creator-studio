import React, { useEffect, useState } from 'react';
import { api, type Health } from '../api';
import { useLibrary } from './Library';
import { VideoCard } from './VideoCard';

export function Dashboard() {
  const items = useLibrary();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    api.health().then(setHealth).catch(() => null);
  }, []);
  const done = items?.filter((p) => p.status === 'done').length ?? 0;
  const active = items?.filter((p) => p.status === 'processing' || p.status === 'queued') ?? [];
  const failed = items?.filter((p) => p.status === 'failed').length ?? 0;
  // En curso primero, luego los más recientes
  const recent = items ? [...active, ...items.filter((i) => !active.includes(i))].slice(0, 8) : [];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <h1>Tus videos</h1>
          <p className="sub" style={{ marginBottom: 0 }}>Escribe una idea y el AI Video Director la convierte en video, o sube una grabación para editarla.</p>
        </div>
        <div className="row">
          <a className="btn gold" href="#/director">+ Nuevo video con IA</a>
          <a className="btn ghost" href="#/nuevo">Subir grabación</a>
        </div>
      </div>

      <div className="stats" style={{ margin: '22px 0 6px' }}>
        <a className="stat link" href="#/videos"><b>{done}</b><span className="muted">terminados</span></a>
        <div className="stat"><b>{active.length}</b><span className="muted">en proceso</span></div>
        {failed > 0 && <div className="stat"><b>{failed}</b><span className="muted">con errores</span></div>}
      </div>

      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h2>Recientes</h2>
        {items && items.length > 0 && <a className="seeall" href="#/videos">Ver los {items.length} videos →</a>}
      </div>
      {items === null && <p className="muted">Cargando…</p>}
      {items?.length === 0 && (
        <div className="card row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Aún no hay videos. Crea uno a partir de una idea, sin grabar.</span>
          <a className="btn gold" href="#/director">Crear el primero</a>
        </div>
      )}
      <div className="vgrid">
        {recent.map((i) => <VideoCard key={i.key} item={i} />)}
      </div>
      {items && items.length > recent.length && (
        <div style={{ textAlign: 'center', marginTop: 22 }}>
          <a className="btn ghost" href="#/videos">Ver toda la biblioteca ({items.length})</a>
        </div>
      )}

      {health && (
        <div className="health" style={{ marginTop: 36 }}>
          <span className={`pill ${health.whisper ? 'done' : 'failed'}`}>Whisper {health.whisperModel}</span>
          <span className={`pill ${health.stock ? 'done' : 'queued'}`}>{health.stockProvider === 'pexels' ? 'Pexels' : 'Pixabay'} {health.stock ? 'conectado' : 'sin API key'}</span>
          <span className={`pill ${health.faceDetector ? 'done' : 'queued'}`}>Detección de rostro</span>
          <span className={`pill ${health.musicTracks ? 'done' : 'queued'}`}>{health.musicTracks} pista(s) de música</span>
        </div>
      )}
    </>
  );
}
