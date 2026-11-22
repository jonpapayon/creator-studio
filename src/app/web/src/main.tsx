import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Dashboard } from './pages/Dashboard';
import { NewProject } from './pages/NewProject';
import { ProjectView } from './pages/ProjectView';

/** Enrutado mínimo por hash: #/ · #/nuevo · #/proyecto/<id> */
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
  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="#/">
          <b>Creator Studio</b>
          <span>Jonatan Constantino</span>
        </a>
        <a className="btn" href="#/nuevo">+ Nuevo proyecto</a>
      </header>
      {page}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
