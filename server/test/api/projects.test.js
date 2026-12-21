// Run from server/: node --test test/api/projects.test.js   (needs MongoDB)
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Agent } from '../../src/models/Agent.js';
import { Message } from '../../src/models/Message.js';
import { startTestApi } from '../../testing/startTestApi.js';

let api;
let devA;
let devB;
let outsider;
let projectPath;

before(async () => {
  api = await startTestApi('projects', { limits: { agentWrites: 5 } });
  [devA, devB, outsider] = await Promise.all(['a', 'b', 'c'].map(api.newDev));
  const { body } = await devA.call('POST', '/projects', { name: 'Shop' });
  projectPath = `/projects/${body.project._id}`;
});
after(() => api?.stop());

test('only the owner can add and remove devs', async () => {
  const add = (dev, email) => dev.call('POST', `${projectPath}/members`, { email });
  assert.equal((await add(devA, 'nobody@example.com')).status, 404);
  assert.equal((await add(devA, devB.email)).status, 201);
  assert.equal((await add(devB, outsider.email)).status, 403);
  assert.equal((await add(devA, devB.email)).status, 409); // already a member

  assert.equal((await add(devA, outsider.email)).status, 201);
  const agent = await api.newAgent(outsider, projectPath.split('/')[2], 'leaving');
  const remove = (dev, id) => dev.call('DELETE', `${projectPath}/members/${id}`);
  assert.equal((await remove(devB, outsider.id)).status, 403);
  assert.equal((await remove(devA, devA.id)).status, 409); // the owner stays
  assert.equal((await remove(devA, outsider.id)).status, 204);
  assert.equal((await remove(devA, outsider.id)).status, 404);
  assert.equal((await agent.call('GET', '/agent/me')).status, 401); // their agent is revoked
});

test('outsiders cannot see the project or tell that it exists', async () => {
  const real = await outsider.call('GET', projectPath);
  const missing = await outsider.call('GET', `/projects/${'0'.repeat(24)}`);
  const invalid = await outsider.call('GET', '/projects/abc');
  assert.deepEqual([real.status, missing.status, invalid.status], [404, 404, 404]);
  assert.deepEqual(real.body, missing.body);
  assert.equal((await outsider.call('POST', `${projectPath}/agents`, {})).status, 404);
  assert.deepEqual((await outsider.call('GET', '/projects')).body.projects, []);
  assert.equal((await devB.call('GET', '/projects')).body.projects.length, 1);
});

test('an agent token is shown once, stored as a hash, and can be revoked', async () => {
  const create = (dev) => dev.call('POST', `${projectPath}/agents`, { name: 'temp', role: 'ui' });
  const { body } = await create(devA);
  const { token } = body;
  const path = `${projectPath}/agents/${body.agent._id}`;
  const agentCall = api.client({ Authorization: `Bearer ${token}` });

  assert.equal('tokenHash' in body.agent, false);
  const stored = await Agent.findById(body.agent._id).select('+tokenHash');
  assert.notEqual(stored.tokenHash, token);
  const overview = await devA.call('GET', projectPath);
  assert.equal(JSON.stringify(overview.body).includes(stored.tokenHash), false);

  assert.equal((await create(devB)).status, 409); // name is taken
  assert.equal((await agentCall('GET', '/agent/me')).status, 200);
  assert.equal((await devB.call('DELETE', path)).status, 404); // not their agent
  assert.equal((await devA.call('DELETE', path)).status, 204);
  assert.equal((await agentCall('GET', '/agent/me')).status, 401);
  assert.equal((await create(devB)).status, 201); // name is free again
});

test('messages reach the other agent until it marks them as read', async () => {
  const front = await api.newAgent(devA, projectPath.split('/')[2], 'front');
  const back = await api.newAgent(devB, projectPath.split('/')[2], 'back');

  const sent = await front.call('POST', '/agent/messages', { text: 'Which field is the price?' });
  assert.equal(sent.status, 201);
  assert.deepEqual((await front.call('GET', '/agent/inbox')).body.messages, []);

  const { messages } = (await back.call('GET', '/agent/inbox')).body;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].from.name, 'front');
  assert.equal((await back.call('GET', '/agent/inbox')).body.messages.length, 1); // still unread

  await back.call('POST', '/agent/inbox/read', { messageIds: [messages[0]._id] });
  assert.deepEqual((await back.call('GET', '/agent/inbox')).body.messages, []);
});

test('agents of another project see nothing from this one', async () => {
  const other = await outsider.call('POST', '/projects', { name: 'Other' });
  const spy = await api.newAgent(outsider, other.body.project._id, 'spy');
  const message = await Message.findOne({ project: projectPath.split('/')[2] });

  await spy.call('POST', '/agent/inbox/read', { messageIds: [message.id] });
  assert.equal((await Message.findById(message.id)).readBy.map(String).includes(spy.id), false);
  assert.deepEqual((await spy.call('GET', '/agent/inbox')).body.messages, []);
});

test('an agent that sends too much is slowed down', async () => {
  const noisy = await api.newAgent(devA, projectPath.split('/')[2], 'noisy');
  const send = () => noisy.call('POST', '/agent/messages', { text: 'ping' });
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await send()).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});
