import React, { useEffect, useRef, useState } from 'react';
import { api, fmtSize } from '../api';

import { STYLES as DIRECTOR_STYLES } from '../../../../shared/director-styles';
const DESIGN_STYLES = Object.values(DIRECTOR_STYLES).map((s) => ({ id: s.id, name: s.name }));
const STYLES = [
  { id: 'editorial', name: 'Editorial', desc: 'Texto grueso blanco, palabras clave en dorado. Recomendado.' },
  { id: 'boxed', name: 'Cajas', desc: 'Cada línea en una caja negra de marca.' },
  { id: 'minimal', name: 'Minimal', desc: 'Revelado palabra a palabra, acentos en serif.' },
];
const PROFILES = [
  { id: 'standard', name: 'Estándar', desc: '1080×1920, calidad para publicar.' },
  { id: 'high', name: 'Alta calidad', desc: 'Más lento, máxima nitidez.' },
  { id: 'preview', name: 'Vista previa', desc: '540×960 rápido, solo para revisar.' },
];

export function NewProject() {
  const [files, setFiles] = useState<File[]>([]);
  const [inbox, setInbox] = useState<Array<{ name: string; size: number }>>([]);
  const [inboxSel, setInboxSel] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [script, setScript] = useState('');
  const [style, setStyle] = useState('editorial');
  const [profile, setProfile] = useState('standard');
  const [brand, setBrand] = useState('jonatan-constantino');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ file: string; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const scriptInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.inbox().then(setInbox).catch(() => null);
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const ok = [...list].filter((f) => /\.(mp4|mov|m4v)$/i.test(f.name));
    const sorted = [...files, ...ok].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    setFiles(sorted);
    if (!name && sorted[0]) setName(sorted[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const uploads: string[] = [];
      for (const f of files) {
        setUpload({ file: f.name, progress: 0 });
        const r = await api.upload(f, (p) => setUpload({ file: f.name, progress: p }));
        uploads.push(r.id);
      }
      setUpload(null);
      const { id } = await api.create({ name, uploads, inbox: inboxSel, script, style, profile, brand });
      location.hash = `#/proyecto/${id}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const hasInput = files.length > 0 || inboxSel.length > 0;
  return (
    <>
      <h1>Nuevo proyecto</h1>
      <p className="sub">Sube una grabación o varias tomas (se unen por orden de nombre).</p>

      <div className="field">
        <label>Video(s)</label>
        <div
          className={`drop ${over ? 'over' : ''}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
        >
          <b>Arrastra aquí tus archivos</b>
          <div className="muted">MP4, MOV o M4V · o haz clic para elegir</div>
          <input ref={input} type="file" accept=".mp4,.mov,.m4v,video/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />
        </div>
        {files.length > 0 && (
          <ul className="files">
            {files.map((f, i) => (
              <li key={f.name + i}>
                <span>{i + 1}. {f.name}</span>
                <span className="muted">{fmtSize(f.size)} · <a href="#/nuevo" onClick={(e) => { e.preventDefault(); setFiles(files.filter((_, j) => j !== i)); }}>quitar</a></span>
              </li>
            ))}
          </ul>
        )}
        {inbox.length > 0 && (
          <>
            <div className="muted" style={{ marginTop: 12 }}>O elige archivos ya copiados en <code>videos/pendientes</code>:</div>
            <ul className="files">
              {inbox.map((f) => (
                <li key={f.name}>
                  <label><input type="checkbox" checked={inboxSel.includes(f.name)} onChange={(e) => setInboxSel(e.target.checked ? [...inboxSel, f.name] : inboxSel.filter((x) => x !== f.name))} /> {f.name}</label>
                  <span className="muted">{fmtSize(f.size)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="field">
        <label>Nombre del proyecto</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. El origen del dinero" />
      </div>

      <div className="field">
        <label>Guion (opcional)</label>
        <textarea value={script} onChange={(e) => setScript(e.target.value)} placeholder="Pega aquí el guion en texto o Markdown. Mejora la precisión de la transcripción." />
        <div><button className="btn ghost" type="button" onClick={() => scriptInput.current?.click()}>Cargar .md / .txt</button></div>
        <input ref={scriptInput} type="file" accept=".md,.txt,text/plain,text/markdown" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setScript(await f.text()); }} />
      </div>

      <div className="field">
        <label>Identidad visual</label>
        <select value={brand} onChange={(e) => setBrand(e.target.value)}>
          <option value="jonatan-constantino">Marca propia (Jonatan Constantino)</option>
          {DESIGN_STYLES.map((s) => <option key={s.id} value={`style:${s.id}`}>Sistema de diseño · {s.name}</option>)}
        </select>
        <span className="muted">Los gráficos, tarjetas y subtítulos usan los colores y tipografías del estilo elegido (los mismos del AI Video Director).</span>
      </div>

      <div className="field">
        <label>Estilo de subtítulos</label>
        <div className="options">
          {STYLES.map((s) => (
            <button key={s.id} type="button" className={`option ${style === s.id ? 'sel' : ''}`} onClick={() => setStyle(s.id)}>
              <b>{s.name}</b><span className="muted">{s.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Formato de salida</label>
        <div className="options">
          {PROFILES.map((s) => (
            <button key={s.id} type="button" className={`option ${profile === s.id ? 'sel' : ''}`} onClick={() => setProfile(s.id)}>
              <b>{s.name}</b><span className="muted">{s.desc}</span>
            </button>
          ))}
        </div>
        <div className="muted">Vertical 9:16 · 30 fps · H.264 + AAC 48 kHz (Reels, Shorts).</div>
      </div>

      {upload && (
        <div className="card" style={{ marginBottom: 16 }}>
          Subiendo {upload.file}… {(upload.progress * 100).toFixed(0)}%
          <div className="bar"><div style={{ width: `${upload.progress * 100}%` }} /></div>
        </div>
      )}
      {error && <div className="error" style={{ marginBottom: 16 }}>{error}</div>}
      <button className="btn gold" disabled={!hasInput || busy} onClick={submit}>{busy ? 'Preparando…' : 'Procesar video'}</button>
    </>
  );
}
