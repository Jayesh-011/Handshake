import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api.js';
import { AuthPage } from './pages/AuthPage.jsx';
import { ProjectPage } from './pages/ProjectPage.jsx';
import { ProjectsPage } from './pages/ProjectsPage.jsx';

// The address after "#" selects the page: "#/projects/<id>", or the project list.
const watchHash = (onChange) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};
const readHash = () => window.location.hash;

export function App() {
  const [user, setUser] = useState(undefined); // undefined = not known yet, null = logged out
  const [, projectId] = /^#\/projects\/(\w+)$/.exec(useSyncExternalStore(watchHash, readHash)) ?? [];

  useEffect(() => {
    const logOut = () => setUser(null);
    window.addEventListener('logged-out', logOut);
    api('GET', '/auth/me').then(({ user: me }) => setUser(me), logOut);
    return () => window.removeEventListener('logged-out', logOut);
  }, []);

  if (user === undefined) return <p className="page">Loading…</p>;
  if (!user) return <AuthPage onLogin={setUser} />;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          Handshake
        </a>
        <span className="muted">{user.name}</span>
        <button
          type="button"
          className="quiet"
          onClick={() => api('POST', '/auth/logout').then(() => setUser(null), console.error)}
        >
          Log out
        </button>
      </header>
      <main className="page">
        {projectId ? (
          <ProjectPage key={projectId} projectId={projectId} user={user} />
        ) : (
          <ProjectsPage />
        )}
      </main>
    </>
  );
}
