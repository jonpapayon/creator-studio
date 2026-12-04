import React, { useRef, useState } from 'react';
import { fmtDuration, type DirectorState, type ProjectListItem } from '../api';

/** Un video de la biblioteca, venga del AI Video Director o del flujo de grabaciones. */
export interface LibraryItem {
  key: string;
  source: 'director' | 'recorded';
  id: string;
  title: string;
  status: DirectorState['status'];
  createdAt: string;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  detail: string | null;
  /** Solo existe el borrador rápido (sin render final). */
  draft: boolean;
  error: string | null;
  progress: number | null;
  href: string;
  poster: string | null;
  video: string | null;
  download: string | null;
}

export const STATUS_LABEL: Record<LibraryItem['status'], string> = { queued: 'En cola', processing: 'Procesando', done: 'Terminado', failed: 'Error' };

export function fromDirector(d: DirectorState): LibraryItem {
  const base = `/api/director/projects/${d.id}`;
  const ok = !!d.result;
  const draft = !ok && !!d.draft;
  return {
    key: `d:${d.id}`, source: 'director', id: d.id, title: d.title, status: d.status, createdAt: d.createdAt, draft,
    durationSec: d.result?.durationSec ?? d.draft?.durationSec ?? null, width: d.result?.width ?? null, height: d.result?.height ?? null,
    detail: d.status === 'processing' || d.status === 'queued' ? d.detail : null, error: d.error, progress: d.status === 'processing' ? d.progress : null,
    href: `#/director/${d.id}`,
    // El parámetro cambia al volver a renderizar: evita ver la miniatura vieja
    poster: ok || draft ? `${base}/poster?v=${encodeURIComponent((d.result ?? d.draft)!.finishedAt)}` : null,
    video: ok ? `${base}/video` : draft ? `${base}/draft-video` : null,
    download: ok ? `${base}/download` : null,
  };
}

export function fromRecorded(p: ProjectListItem): LibraryItem {
  const ok = !!p.result;
  return {
    key: `r:${p.id}`, source: 'recorded', id: p.id, title: p.name, status: p.status, createdAt: p.createdAt, draft: false,
    durationSec: p.result?.durationSec ?? null, width: p.result?.width ?? null, height: p.result?.height ?? null,
    detail: null, error: p.error, progress: null,
    href: `#/proyecto/${p.id}`,
    poster: ok ? `/api/projects/${p.id}/poster` : null,
    video: ok ? `/api/projects/${p.id}/video` : null,
    download: null,
  };
}

const dateFmt = (iso: string) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

export function VideoCard({ item }: { item: LibraryItem }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [hover, setHover] = useState(false);
  const [posterOk, setPosterOk] = useState(true);
  const ratio = item.width && item.height ? `${item.width} / ${item.height}` : '9 / 16';
  const enter = () => {
    if (!item.video) return;
    // Vista previa silenciada al pasar el ratón (el <video> se monta con autoPlay)
    setHover(true);
  };
  const leave = () => {
    setHover(false);
    if (ref.current) { ref.current.pause(); ref.current.currentTime = 0; }
  };
  return (
    <a className="vcard" href={item.href} onMouseEnter={enter} onMouseLeave={leave} onFocus={enter} onBlur={leave}>
      <div className="vthumb" style={{ aspectRatio: ratio }}>
        {item.poster && posterOk ? (
          <img src={item.poster} alt="" loading="lazy" onError={() => setPosterOk(false)} />
        ) : (
          <div className="vthumb-empty">{item.status === 'done' ? 'Sin miniatura' : STATUS_LABEL[item.status]}</div>
        )}
        {item.video && hover && <video ref={ref} src={item.video} muted autoPlay playsInline loop preload="auto" />}
        {item.durationSec != null && <span className="vdur">{fmtDuration(item.durationSec)}</span>}
        {item.status !== 'done' && <span className={`pill ${item.status} vstatus`}>{STATUS_LABEL[item.status]}</span>}
        {item.progress != null && <div className="vprogress"><span style={{ width: `${Math.round(item.progress * 100)}%` }} /></div>}
      </div>
      <div className="vmeta">
        <h3>{item.title}</h3>
        <div className="muted">{dateFmt(item.createdAt)}</div>
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <span className="tag">{item.source === 'director' ? 'AI Director' : 'Grabado'}</span>
          {item.draft && <span className="tag draft">Borrador</span>}
          {item.width && item.height && <span className="tag">{item.width > item.height ? '16:9' : item.width === item.height ? '1:1' : '9:16'}</span>}
        </div>
        {item.detail && <div className="muted" style={{ marginTop: 6 }}>{item.detail}</div>}
        {item.error && <div className="warn">{item.error.slice(0, 110)}</div>}
      </div>
      {item.download && (
        <span
          className="vdownload"
          role="button"
          title="Descargar MP4"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); location.href = item.download!; }}
        >
          ↓
        </span>
      )}
    </a>
  );
}
