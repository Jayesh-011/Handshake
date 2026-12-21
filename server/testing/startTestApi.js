import { once } from 'node:events';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createLive } from '../src/live.js';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27017';

// Starts the real API on a free port with its own temporary database.
export async function startTestApi(name, { limits } = {}) {
  await mongoose.connect(MONGO_URL, {
    dbName: `handshake_test_${name}_${process.pid}`,
    serverSelectionTimeoutMS: 3000,
  });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const jwtSecret = 'test-secret-test-secret-test-secret';
  const live = createLive({ jwtSecret });
  const server = createApp({
    jwtSecret,
    onProjectChange: live.notify,
    limits: { auth: 1000, agentWrites: 1000, ...limits },
  }).listen(0, '127.0.0.1');
  live.io.attach(server);
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  // Returns a function that sends requests with the given headers.
  const client = (headers = {}) =>
    async function call(method, path, body) {
      const res = await fetch(baseUrl + path, {
        method,
        headers: { ...headers, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      const raw = await res.text();
      return { status: res.status, headers: res.headers, body: raw ? JSON.parse(raw) : null };
    };

  return {
    baseUrl,
    client,

    async newDev(name) {
      const email = `${name}@example.com`;
      const res = await client()('POST', '/auth/register', {
        name,
        email,
        password: 'correct-horse',
      });
      const cookie = res.headers.get('set-cookie').split(';')[0];
      return { id: res.body.user._id, email, cookie, call: client({ Cookie: cookie }) };
    },

    async newAgent(dev, projectId, name) {
      const path = `/projects/${projectId}/agents`;
      const { body } = await dev.call('POST', path, { name, role: name });
      const call = client({ Authorization: `Bearer ${body.token}` });
      return { id: body.agent._id, token: body.token, call };
    },

    async stop() {
      server.closeAllConnections();
      await live.io.close(); // also closes the HTTP server
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
}
