import { useState } from 'react';
import { api } from '../api.js';
import { useAction } from '../useAction.js';
import { Form } from './Form.jsx';

// The developers of a project, each with their connected agents.
export function Connections({ project, agents, user, reload }) {
  const [newAgent, setNewAgent] = useState(null); // { name, token, installer }, shown once
  const path = `/projects/${project._id}`;
  const isOwner = project.owner === user._id;

  const { run, busy, error } = useAction(async (question, url) => {
    if (!window.confirm(question)) return;
    await api('DELETE', url);
    await reload();
  });
  const revoke = ({ _id, name }) =>
    run(`Revoke ${name}? Its token stops working, and open proposals no longer wait for it.`, `${path}/agents/${_id}`);
  const remove = ({ _id, name }) =>
    run(`Remove ${name}? All of their agents are revoked too.`, `${path}/members/${_id}`);

  return (
    <aside>
      <h2>Connections</h2>
      {project.members.map((member) => (
        <div key={member._id} className="member">
          <div className="line">
            <span title={member.email}>
              {member.name}
              {member._id === user._id && <span className="muted"> (you)</span>}
            </span>
            {isOwner && member._id !== user._id && (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                aria-label={`Remove ${member.name}`}
                onClick={() => remove(member)}
              >
                Remove
              </button>
            )}
          </div>
          {agents
            .filter(({ owner }) => owner === member._id)
            .map((agent) => (
              <div key={agent._id} className="line agent">
                <span>
                  <code>{agent.name}</code> <span className="muted">{agent.role}</span>
                </span>
                {member._id === user._id && (
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    aria-label={`Revoke ${agent.name}`}
                    onClick={() => revoke(agent)}
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
        </div>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {newAgent && <NewToken {...newAgent} onClose={() => setNewAgent(null)} />}
      <details className="add">
        <summary>Connect an agent</summary>
        <Form
          fields={[
            { name: 'name', label: 'Name', maxLength: 40 },
            { name: 'role', label: 'Role', placeholder: 'frontend', maxLength: 40 },
          ]}
          button="Connect"
          onSubmit={async (values) => {
            const { agent, token, installer } = await api('POST', `${path}/agents`, values);
            setNewAgent({ name: agent.name, token, installer });
            await reload();
          }}
        />
      </details>
      {isOwner && (
        <details className="add">
          <summary>Add a developer</summary>
          <Form
            fields={[{ name: 'email', label: 'Email of their account', type: 'email' }]}
            button="Add"
            onSubmit={async (values) => {
              await api('POST', `${path}/members`, values);
              await reload();
            }}
          />
        </details>
      )}
    </aside>
  );
}

function NewToken({ name, token, installer, onClose }) {
  const { origin } = window.location;
  return (
    <div className="token">
      {installer ? (
        <>
          <p>
            1. Run this in the folder of <strong>{name}</strong>:
          </p>
          <CopyText text={`npx -y ${origin}${installer} init ${origin}`} />
          <p>2. Paste this token when it asks. It is shown only once.</p>
          <CopyText text={token} />
        </>
      ) : (
        <>
          <p>
            Save this as <code>.handshake.json</code> in the folder of <strong>{name}</strong>. It
            is shown only once. Do not commit it.
          </p>
          <CopyText text={JSON.stringify({ url: origin, token }, null, 2)} />
        </>
      )}
      <button type="button" className="primary" onClick={onClose}>
        Done
      </button>
    </div>
  );
}

function CopyText({ text }) {
  const [copied, setCopied] = useState(false);
  const { run, error } = useAction(async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  });
  return (
    <>
      <pre>{text}</pre>
      {/* Browsers offer the clipboard only on https and on this PC. */}
      {navigator.clipboard && (
        <button type="button" className="quiet" onClick={run}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
