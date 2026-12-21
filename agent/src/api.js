import { debug } from './debug.js';

// Returns a function that calls the Handshake API as this agent.
// It throws an Error with a message that is useful to the agent, and `status` if there was one.
export function createApi({ url, token }, { timeoutMs = 10_000 } = {}) {
  return async function call(method, path, body) {
    debug('call', 'in:', method, path);

    let status;
    let raw;
    try {
      const res = await fetch(`${url}/api/agent${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      raw = await res.text();
    } catch (err) {
      debug('call', 'failed:', err.message);
      throw new Error(`Cannot reach the Handshake server at ${url}`);
    }
    debug('call', 'out:', status);

    let json = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error(`${url} did not answer like a Handshake server (status ${status})`);
    }
    if (status >= 400) throw Object.assign(new Error(describeError(status, json)), { status });
    return json;
  };
}

function describeError(status, json) {
  const details = (json?.details ?? []).map(({ field, message }) => `${field}: ${message}`);
  return [`${json?.error ?? 'Request failed'} (status ${status})`, ...details].join('\n');
}
