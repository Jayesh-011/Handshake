// Run from server/: node --test test/api/live.test.js   (needs MongoDB)
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { io } from 'socket.io-client';
import { startTestApi } from '../../testing/startTestApi.js';

let api;
let dev;
let outsider;
let projectId;
const sockets = [];

before(async () => {
  api = await startTestApi('live');
  [dev, outsider] = await Promise.all(['a', 'b'].map(api.newDev));
});
after(async () => {
  for (const socket of sockets) socket.close();
  await api?.stop();
});
beforeEach(async () => {
  projectId = (await dev.call('POST', '/projects', { name: 'Shop' })).body.project._id;
});

function connect(cookie, id) {
  const socket = io(new URL(api.baseUrl).origin, {
    auth: { projectId: id },
    extraHeaders: cookie ? { Cookie: cookie } : {},
    forceNew: true,
    reconnection: false,
  });
  sockets.push(socket);
  return socket;
}
const wait = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(2000) });

test('a member is told about writes by devs and agents', async (t) => {
  const agent = await api.newAgent(dev, projectId, 'back');
  const socket = connect(dev.cookie, projectId);
  await wait(socket, 'connect');

  const writes = {
    message: () => agent.call('POST', '/agent/messages', { text: 'hi' }),
    'new agent': () => api.newAgent(dev, projectId, 'front'),
    revoke: () => dev.call('DELETE', `/projects/${projectId}/agents/${agent.id}`),
  };
  for (const [name, write] of Object.entries(writes)) {
    await Promise.all([wait(socket, 'changed'), write()]);
    t.diagnostic(`${name} -> changed`);
  }
});

test('reads and other projects send nothing', async () => {
  const other = (await dev.call('POST', '/projects', { name: 'Other' })).body.project._id;
  const socket = connect(dev.cookie, projectId);
  await wait(socket, 'connect');
  let count = 0;
  socket.on('changed', () => {
    count += 1;
  });

  await dev.call('GET', `/projects/${projectId}`);
  await api.newAgent(dev, other, 'x');
  // This write is sent last, so anything wrong would have arrived before it.
  await Promise.all([wait(socket, 'changed'), api.newAgent(dev, projectId, 'x')]);
  assert.equal(count, 1);
});

test('refuses strangers, outsiders and bad project ids', async () => {
  const cases = [
    [null, projectId, /log in/],
    ['handshake_session=fake', projectId, /log in/],
    [outsider.cookie, projectId, /not found/],
    [dev.cookie, { $ne: null }, /not found/],
    [dev.cookie, undefined, /not found/],
  ];
  for (const [cookie, id, message] of cases) {
    const [err] = await wait(connect(cookie, id), 'connect_error');
    assert.match(err.message, message);
  }
});

test('a removed member and a logged out dev are disconnected at the next change', async (t) => {
  await dev.call('POST', `/projects/${projectId}/members`, { email: outsider.email });
  const [owner, member] = [connect(dev.cookie, projectId), connect(outsider.cookie, projectId)];
  await Promise.all([wait(owner, 'connect'), wait(member, 'connect')]);

  const [[reason]] = await Promise.all([
    wait(member, 'disconnect'),
    wait(owner, 'changed'),
    dev.call('DELETE', `/projects/${projectId}/members/${outsider.id}`),
  ]);
  t.diagnostic(`removed member: ${reason}`);
  assert.equal(reason, 'io server disconnect');

  const agent = await api.newAgent(dev, projectId, 'last');
  await dev.call('POST', '/auth/logout');
  await Promise.all([
    wait(owner, 'disconnect'),
    agent.call('POST', '/agent/messages', { text: 'hi' }),
  ]);
});
