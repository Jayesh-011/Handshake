import { Connections } from '../components/Connections.jsx';
import { Contract } from '../components/Contract.jsx';
import { useProject } from '../useProject.js';

export function ProjectPage({ projectId, user }) {
  const { data, error, live, reload } = useProject(projectId);
  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;

  const { project, agents, contracts } = data;
  return (
    <>
      <div className="title">
        <h1>{project.name}</h1>
        <span className={live ? 'live on' : 'live'} role="status">
          {live ? 'Live' : 'Connecting…'}
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="columns">
        <Contract contracts={contracts} />
        <Connections project={project} agents={agents} user={user} reload={reload} />
      </div>
    </>
  );
}
