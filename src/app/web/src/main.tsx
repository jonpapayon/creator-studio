import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Dashboard } from './pages/Dashboard';
import { Director } from './pages/Director';
import { VoiceStudio } from './pages/VoiceStudio';
import { DirectorProject } from './pages/DirectorProject';
import { NewProject } from './pages/NewProject';
import { ProjectView } from './pages/ProjectView';

/** Enrutado mínimo por hash: #/ · #/nuevo · #/proyecto/<id> · #/director · #/director/<id> · #/voces[?project=<id>] */
function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

function App() {
  const route = useRoute();
  let page: React.ReactNode = <Dashboard />;
  if (route[0] === 'nuevo') page = <NewProject />;
  if (route[0] === 'proyecto' && route[1]) page = <ProjectView id={route[1]} />;
  if (route[0] === 'director') page = route[1] ? <DirectorProject id={route[1]} /> : <Director />;
  if (route[0]?.startsWith('voces')) page = <VoiceStudio projectId={new URLSearchParams(location.hash.split('?')[1] ?? '').get('project')} />;
  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="#/">
          <b>Creator Studio</b>
          <span>Jonatan Constantino</span>
        </a>
        <nav className="row">
          <a className={`btn ${route[0] === 'director' ? '' : 'ghost'}`} href="#/director">AI Video Director</a>
          <a className={`btn ${route[0]?.startsWith('voces') ? '' : 'ghost'}`} href="#/voces">Voice Studio</a>
          <a className={`btn ${route[0] === 'director' ? 'ghost' : ''}`} href="#/nuevo">+ Nuevo proyecto</a>
        </nav>
      </header>
      {page}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
