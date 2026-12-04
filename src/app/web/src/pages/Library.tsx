import React, { useEffect, useMemo, useState } from 'react';
import { api, director, subscribe } from '../api';
import { fromDirector, fromRecorded, VideoCard, type LibraryItem } from './VideoCard';

type Filter = 'all' | 'director' | 'recorded' | 'active' | 'failed';
type Sort = 'new' | 'old' | 'long';

const FILTERS: Array<[Filter, string]> = [
  ['all', 'Todos'],
  ['director', 'AI Director'],
  ['recorded', 'Grabados'],
  ['active', 'En proceso'],
  ['failed', 'Con error'],
];

/** Carga y mantiene al día todos los videos (Director + grabaciones). */
export function useLibrary(): LibraryItem[] | null {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  useEffect(() => {
    const load = () =>
      Promise.all([director.projects().catch(() => []), api.projects().catch(() => [])]).then(([d, r]) =>
        setItems([...d.map(fromDirector), ...r.map(fromRecorded)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      );
    load();
    return subscribe((e) => {
      if (e.type === 'director' || e.type === 'stage-done' || e.type === 'project-done' || e.type === 'project-failed' || e.type === 'queue') load();
    });
  }, []);
  return items;
}

export function Library() {
  const items = useLibrary();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('new');

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, director: 0, recorded: 0, active: 0, failed: 0 };
    for (const i of items ?? []) {
      c.all++;
      c[i.source]++;
      if (i.status === 'processing' || i.status === 'queued') c.active++;
      if (i.status === 'failed') c.failed++;
    }
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (items ?? []).filter((i) => {
      if (filter === 'director' || filter === 'recorded') { if (i.source !== filter) return false; }
      if (filter === 'active' && !(i.status === 'processing' || i.status === 'queued')) return false;
      if (filter === 'failed' && i.status !== 'failed') return false;
      return !needle || i.title.toLowerCase().includes(needle);
    });
    if (sort === 'old') list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (sort === 'long') list.sort((a, b) => (b.durationSec ?? 0) - (a.durationSec ?? 0));
    return list;
  }, [items, q, filter, sort]);

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <h1>Biblioteca</h1>
          <p className="sub" style={{ marginBottom: 0 }}>{items ? `${counts.all} videos · pasa el ratón para verlos, haz clic para abrirlos` : 'Cargando…'}</p>
        </div>
        <a className="btn gold" href="#/director">+ Nuevo video</a>
      </div>

      <div className="libbar">
        <input className="libsearch" type="search" placeholder="Buscar por título…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="segmented">
          {FILTERS.filter(([f]) => f === 'all' || counts[f] > 0).map(([f, label]) => (
            <button key={f} type="button" className={filter === f ? 'sel' : ''} onClick={() => setFilter(f)}>
              {label} <span className="count">{counts[f]}</span>
            </button>
          ))}
        </div>
        <select className="libsort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
          <option value="new">Más recientes</option>
          <option value="old">Más antiguos</option>
          <option value="long">Más largos</option>
        </select>
      </div>

      {items && shown.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <h3>{items.length ? 'Ningún video coincide' : 'Aún no hay videos'}</h3>
          <p className="muted">{items.length ? 'Prueba con otra búsqueda o quita el filtro.' : 'Crea el primero con el AI Video Director.'}</p>
          {items.length ? <button className="btn ghost" onClick={() => { setQ(''); setFilter('all'); }}>Ver todos</button> : <a className="btn gold" href="#/director">Crear video</a>}
        </div>
      )}
      <div className="vgrid">
        {shown.map((i) => <VideoCard key={i.key} item={i} />)}
      </div>
    </>
  );
}
