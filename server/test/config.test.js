import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const env = { MONGO_URL: 'mongodb://127.0.0.1/unused', JWT_SECRET: 'x'.repeat(32) };

test('trusts only proxies on this PC, unless TRUST_PROXY is set', () => {
  assert.equal(loadConfig(env).trustProxy, 'loopback');
  assert.equal(loadConfig({ ...env, TRUST_PROXY: 'uniquelocal' }).trustProxy, 'uniquelocal');
});

// Sends wrong logins from two visitors behind a proxy on 127.0.0.1. The limit is one per visitor.
async function statuses(trustProxy) {
  const app = createApp({ jwtSecret: env.JWT_SECRET, trustProxy, limits: { auth: 1 } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/auth/login`;
  const result = [];
  for (const visitor of ['192.168.1.5', '192.168.1.6']) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': visitor },
      body: '{}', // refused before the database is used
    });
    result.push(res.status);
  }
  server.close();
  return result;
}

test('counts visitors apart only behind a trusted proxy', async () => {
  assert.ok(!(await statuses('loopback')).includes(429));
  assert.equal((await statuses('uniquelocal'))[1], 429);
});
