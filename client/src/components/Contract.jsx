import { useState } from 'react';
import { filterItems } from '../filterItems.js';

const EMPTY = { version: 0, endpoints: [], decisions: [] };

// The approved endpoints and decisions: the newest version, or an older one that the dev selects.
export function Contract({ contracts }) {
  const [tab, setTab] = useState('endpoints');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null); // null = always the newest
  const newest = contracts[0] ?? EMPTY;
  const shown = contracts.find(({ version }) => version === selected) ?? newest;
  const items = filterItems(shown[tab], search);

  function selectVersion(event) {
    const version = Number(event.target.value);
    setSelected(version === newest.version ? null : version);
  }

  return (
    <section>
      <div className="toolbar">
        {['endpoints', 'decisions'].map((name) => (
          <button
            key={name}
            type="button"
            className="tab"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name === 'endpoints' ? 'Endpoints' : 'Decisions'}
            <span className="count">{shown[name].length}</span>
          </button>
        ))}
        <input
          type="search"
          aria-label="Search"
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {contracts.length > 0 && (
          <select aria-label="Contract version" value={shown.version} onChange={selectVersion}>
            {contracts.map(({ version }) => (
              <option key={version} value={version}>
                v{version}
                {version === newest.version ? ' (current)' : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {items.length === 0 && (
        <p className="empty">
          {shown[tab].length === 0
            ? `No ${tab} yet. They appear here when every developer approved them in their agent.`
            : 'Nothing matches your search.'}
        </p>
      )}
      <ul className="rows">
        {items.map((item) =>
          tab === 'endpoints' ? (
            <Endpoint key={`${item.method} ${item.path}`} {...item} />
          ) : (
            <li key={item.title} className="decision">
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function Endpoint({ method, path, request, response }) {
  return (
    <li>
      <details>
        <summary className="row">
          <code className={`method ${method}`}>{method}</code>
          <code className="path">{path}</code>
        </summary>
        <div className="bodies">
          <Body title="Request" value={request} />
          <Body title="Response" value={response} />
        </div>
      </details>
    </li>
  );
}

function Body({ title, value }) {
  return (
    <div>
      <h4>{title}</h4>
      {value === null ? (
        <p className="muted">No body</p>
      ) : (
        <pre>{JSON.stringify(value, null, 2)}</pre>
      )}
    </div>
  );
}
