// Calls the Handshake API. Throws an Error with a message we can show to the user.
export async function api(method, path, body) {
  let res;
  let json;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const raw = await res.text();
    json = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Error('Cannot reach the server');
  }
  if (res.ok) return json;

  // App.jsx listens to this and shows the login page.
  if (res.status === 401) window.dispatchEvent(new Event('logged-out'));
  const details = (json?.details ?? []).map(({ field, message }) => `${field}: ${message}`);
  throw new Error([json?.error ?? 'Request failed', ...details].join('. '));
}
