import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Form } from '../components/Form.jsx';

const openProject = (id) => {
  window.location.hash = `#/projects/${id}`;
};

export function ProjectsPage() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('GET', '/projects').then(
      (body) => setProjects(body.projects),
      (err) => setError(err.message),
    );
  }, []);

  return (
    <>
      <h1>Projects</h1>
      {error && <p className="error">{error}</p>}
      {projects?.length === 0 && (
        <p className="muted">No projects yet. Create one, or ask your teammate to add you by email.</p>
      )}
      {projects?.length > 0 && (
        <ul className="rows">
          {projects.map(({ _id, name, contractVersion }) => (
            <li key={_id}>
              <a className="row" href={`#/projects/${_id}`}>
                {name}
                <span className="muted">Version {contractVersion}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <section className="narrow">
        <h2>New project</h2>
        <Form
          fields={[{ name: 'name', label: 'Name', maxLength: 80 }]}
          button="Create project"
          onSubmit={async (values) => {
            const { project } = await api('POST', '/projects', values);
            openProject(project._id);
          }}
        />
      </section>
    </>
  );
}
