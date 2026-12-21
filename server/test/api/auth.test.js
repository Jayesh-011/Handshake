// Run from server/: node --test test/api/auth.test.js   (needs MongoDB)
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { loadConfig } from '../../src/config.js';
import { startTestApi } from '../../testing/startTestApi.js';

let api;
before(async () => {
  api = await startTestApi('auth', { limits: { auth: 16 } });
});
after(() => api?.stop());

const account = { name: 'Dev A', email: 'a@example.com', password: 'correct-horse' };

test('register logs the dev in with a protected cookie and hides the hash', async () => {
  const res = await api.client()('POST', '/auth/register', account);
  assert.equal(res.status, 201);
  assert.equal('passwordHash' in res.body.user, false);

  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);

  const me = await api.client({ Cookie: cookie.split(';')[0] })('GET', '/auth/me');
  assert.equal(me.body.user.email, 'a@example.com');
});

test('register refuses a used email and bad input', async () => {
  const call = api.client();
  assert.equal((await call('POST', '/auth/register', account)).status, 409);

  const bad = await call('POST', '/auth/register', { name: '', email: 'x', password: 'short' });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.details.map((d) => d.field).sort(), ['email', 'name', 'password']);
});

test('login works, and wrong email and wrong password look the same', async () => {
  const call = api.client();
  const { email, password } = account;
  assert.equal((await call('POST', '/auth/login', { email: 'A@Example.com', password })).status, 200);

  const wrongPassword = await call('POST', '/auth/login', { email, password: 'wrong-password' });
  const wrongEmail = await call('POST', '/auth/login', { email: 'no@example.com', password });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongEmail.body, wrongPassword.body);

  // An object instead of text is a classic MongoDB injection attempt.
  const injection = await call('POST', '/auth/login', { email: { $ne: null }, password });
  assert.equal(injection.status, 400);
});

test('missing, forged and unsigned sessions are refused', async () => {
  const forged = jwt.sign({}, 'another-secret', { subject: '0'.repeat(24) });
  const unsigned = jwt.sign({}, '', { subject: '0'.repeat(24), algorithm: 'none' });
  for (const headers of [
    {},
    { Cookie: `handshake_session=${forged}` },
    { Cookie: `handshake_session=${unsigned}` },
  ]) {
    assert.equal((await api.client(headers)('GET', '/auth/me')).status, 401);
  }
});

test('logout ends every session of the dev, also a copied cookie', async (t) => {
  const devB = await api.newDev('b');
  const login = { email: devB.email, password: 'correct-horse' };
  const second = await api.client()('POST', '/auth/login', login);
  assert.equal('sessionVersion' in second.body.user, false);
  const secondCookie = second.headers.get('set-cookie').split(';')[0];
  const status = async (Cookie) => (await api.client({ Cookie })('GET', '/auth/me')).status;
  assert.deepEqual([await status(devB.cookie), await status(secondCookie)], [200, 200]);

  assert.equal((await devB.call('POST', '/auth/logout')).status, 204);
  const after = [await status(devB.cookie), await status(secondCookie)];
  t.diagnostic(`after logout: ${after}`);
  assert.deepEqual(after, [401, 401]);
  assert.equal((await devB.call('POST', '/auth/logout')).status, 204); // twice does no harm

  const again = await api.client()('POST', '/auth/login', login);
  assert.equal(await status(again.headers.get('set-cookie').split(';')[0]), 200);
});

test('cookies from before session versions still work', async () => {
  const devC = await api.newDev('c');
  const old = jwt.sign({}, 'test-secret-test-secret-test-secret', { subject: devC.id });
  const me = await api.client({ Cookie: `handshake_session=${old}` })('GET', '/auth/me');
  assert.equal(me.status, 200);
});

test('broken JSON and unknown routes give clean errors', async () => {
  const broken = await fetch(`${api.baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{oops',
  });
  assert.equal(broken.status, 400);
  assert.equal((await api.client()('GET', '/nope')).status, 404);
});

test('too many login attempts are blocked', async () => {
  const attempt = () =>
    api.client()('POST', '/auth/login', { email: 'a@example.com', password: 'wrong-password' });
  const results = await Promise.all(Array.from({ length: 16 }, attempt));
  const blocked = results.find((res) => res.status === 429);
  assert.ok(blocked);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);

  // A local proxy such as Tailscale sends the real IP, so other visitors can still log in.
  const otherVisitor = await api.client({ 'X-Forwarded-For': '100.64.0.9' })(
    'POST', '/auth/login', { email: 'a@example.com', password: 'wrong-password' },
  );
  assert.equal(otherVisitor.status, 401);
});

test('config refuses a missing database, a weak secret and a bad port', () => {
  const good = { MONGO_URL: 'mongodb://x', JWT_SECRET: 'x'.repeat(32) };
  assert.equal(loadConfig(good).port, 4000);
  assert.throws(() => loadConfig({ ...good, MONGO_URL: '' }), /MONGO_URL/);
  assert.throws(() => loadConfig({ ...good, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ ...good, PORT: 'abc' }), /PORT/);
});
