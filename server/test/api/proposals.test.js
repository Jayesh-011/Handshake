// Run from server/: node --test test/api/proposals.test.js   (needs MongoDB)
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Contract } from '../../src/models/Contract.js';
import { Message } from '../../src/models/Message.js';
import { Project } from '../../src/models/Project.js';
import { Proposal } from '../../src/models/Proposal.js';
import { startTestApi } from '../../testing/startTestApi.js';

let api;
let devA;
let devB;
let devC;
let projectId;
let front;
let back;

before(async () => {
  api = await startTestApi('proposals');
  [devA, devB, devC] = await Promise.all(['a', 'b', 'c'].map(api.newDev));
});
after(() => api?.stop());

// Every test gets a fresh project with two devs and two agents.
beforeEach(async () => {
  const { body } = await devA.call('POST', '/projects', { name: 'Shop' });
  projectId = body.project._id;
  await addMember(devB);
  front = await api.newAgent(devA, projectId, 'front');
  back = await api.newAgent(devB, projectId, 'back');
});

const addMember = (dev) =>
  devA.call('POST', `/projects/${projectId}/members`, { email: dev.email });
const endpoint = (path, request = { amount: 'number' }) => ({
  kind: 'endpoint',
  action: 'set',
  method: 'POST',
  path,
  request,
  response: { id: 'string' },
});
const decision = (title, text) => ({ kind: 'decision', action: 'set', title, text });
const propose = (agent, changes, extra) =>
  agent.call('POST', '/agent/proposals', { reason: 'For checkout', changes, ...extra });
const decide = (agent, proposal, answer, reason) =>
  agent.call('POST', `/agent/proposals/${proposal._id}/decision`, { decision: answer, reason });
const contractOf = async (agent) => (await agent.call('GET', '/agent/contract')).body.contract;
const pendingOf = async (agent) => (await agent.call('GET', '/agent/proposals')).body.proposals;
const inboxOf = async (agent) =>
  (await agent.call('GET', '/agent/inbox')).body.messages.map((message) => message.text);

// The back agent proposes, the front agent's developer approves.
async function publish(changes) {
  const { proposal } = (await propose(back, changes)).body;
  return (await decide(front, proposal, 'approve')).body.proposal;
}

test('full flow: endpoints and a decision in one proposal, approved by the other dev', async (t) => {
  const changes = [endpoint('/orders'), endpoint('/carts'), decision('Login', 'Use JWT')];
  const { status, body } = await propose(back, changes);
  assert.equal(status, 201);
  assert.equal(body.proposal.status, 'pending');
  assert.match((await inboxOf(front))[0], /back proposed: set POST \/orders, set POST \/carts/);
  assert.deepEqual(await inboxOf(back), []);

  const [pending] = await pendingOf(front);
  assert.deepEqual([pending.waitingFor, pending.answeredByYou], [['front'], false]);
  assert.equal((await pendingOf(back))[0].answeredByYou, true);

  assert.equal((await decide(front, body.proposal, 'approve')).body.proposal.status, 'approved');
  const contract = await contractOf(back);
  t.diagnostic(`contract: ${JSON.stringify(contract)}`);
  assert.equal(contract.version, 1);
  assert.deepEqual(contract.endpoints.map(({ path }) => path), ['/orders', '/carts']);
  assert.deepEqual(contract.decisions, [{ title: 'Login', text: 'Use JWT' }]);
  for (const agent of [front, back]) {
    assert.match((await inboxOf(agent)).at(-1), /Everyone approved: .*version 1\. You can build/);
  }
  assert.deepEqual(await pendingOf(front), []);
});

test('approving one proposal does not touch the others', async () => {
  const proposals = [];
  for (const path of ['/a', '/b', '/c']) {
    proposals.push((await propose(back, [endpoint(path)])).body.proposal);
  }
  for (const proposal of proposals) {
    assert.equal((await decide(front, proposal, 'approve')).body.proposal.status, 'approved');
  }
  const { version, endpoints } = await contractOf(front);
  assert.deepEqual([version, endpoints.map(({ path }) => path)], [3, ['/a', '/b', '/c']]);
});

test('a rejection needs a reason, reaches the other agent and is final', async () => {
  const { proposal } = (await propose(back, [endpoint('/orders')])).body;
  assert.equal((await decide(front, proposal, 'reject')).status, 400);
  assert.equal((await decide(front, proposal, 'reject', 'Call it price')).status, 200);
  assert.match((await inboxOf(back))[0], /a rejected: .*Reason: Call it price/);
  assert.equal((await decide(front, proposal, 'approve')).status, 409);
  assert.equal((await contractOf(back)).version, 0);
});

test('two pending proposals cannot change the same item, but one can replace the other', async () => {
  const old = (await propose(back, [endpoint('/orders'), endpoint('/carts')])).body.proposal;
  const counter = [endpoint('/orders', { price: 'number' })];
  const refused = await propose(front, counter);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, new RegExp(`${old._id}.*POST /orders`));
  assert.equal((await propose(front, [decision('Login', 'x')])).status, 201); // other item

  const { proposal } = (await propose(front, counter, { replaces: old._id })).body;
  assert.equal((await Proposal.findById(old._id)).status, 'replaced');
  assert.equal((await decide(front, old, 'approve')).status, 409);
  assert.equal((await decide(back, proposal, 'approve')).body.proposal.status, 'approved');
  assert.equal((await propose(back, counter, { replaces: old._id })).status, 409);
});

test('the same item proposed at the same moment: exactly one wins', async () => {
  const results = await Promise.all(
    [front, back, front, back].map((agent) => propose(agent, [endpoint('/orders')])),
  );
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409, 409, 409]);
});

test('a dry run finds problems but saves nothing', async () => {
  const dryRun = { dryRun: true };
  assert.equal((await propose(back, [endpoint('/orders')], dryRun)).status, 201);
  assert.equal(await Proposal.countDocuments({ project: projectId }), 0);
  assert.deepEqual(await inboxOf(front), []);
  await propose(back, [endpoint('/orders')]);
  assert.equal((await propose(front, [endpoint('/orders')], dryRun)).status, 409);
});

test('a project with one dev needs no second approval', async () => {
  projectId = (await devA.call('POST', '/projects', { name: 'Solo' })).body.project._id;
  const agent = await api.newAgent(devA, projectId, 'solo');
  assert.equal((await propose(agent, [endpoint('/x')])).body.proposal.status, 'approved');
});

test('two agents of one dev: each session must approve', async () => {
  projectId = (await devA.call('POST', '/projects', { name: 'Own' })).body.project._id;
  const [one, two] = [
    await api.newAgent(devA, projectId, 'one'),
    await api.newAgent(devA, projectId, 'two'),
  ];
  const { proposal } = (await propose(one, [endpoint('/orders')])).body;
  assert.equal(proposal.status, 'pending');
  assert.equal((await contractOf(one)).version, 0);
  assert.equal((await decide(one, proposal, 'approve')).body.proposal.status, 'pending');
  const [seenByTwo] = await pendingOf(two);
  assert.deepEqual([seenByTwo.waitingFor, seenByTwo.answeredByYou], [['two'], false]);
  assert.equal((await pendingOf(one))[0].answeredByYou, true);
  assert.deepEqual((await inboxOf(two)).length, 1); // the proposal, not "Everyone approved"

  assert.equal((await decide(two, proposal, 'approve')).body.proposal.status, 'approved');
  assert.equal((await contractOf(one)).version, 1);

  const second = (await propose(one, [endpoint('/carts')])).body.proposal;
  assert.equal((await decide(two, second, 'reject', 'No')).body.proposal.status, 'rejected');
  assert.equal((await contractOf(one)).version, 1);
});

test('revoking an agent unblocks proposals, but not for a dev who never answered', async () => {
  const extra = await api.newAgent(devA, projectId, 'extra');
  const { proposal } = (await propose(back, [endpoint('/orders')])).body;
  await decide(front, proposal, 'approve');
  assert.deepEqual((await pendingOf(front))[0].waitingFor, ['extra']);
  const revoke = (dev, agent) =>
    dev.call('DELETE', `/projects/${projectId}/agents/${agent.id}`);
  assert.equal((await revoke(devA, extra)).status, 204);
  assert.equal((await Proposal.findById(proposal._id)).status, 'approved');

  const second = (await propose(front, [endpoint('/carts')])).body.proposal;
  await revoke(devB, back);
  assert.equal((await Proposal.findById(second._id)).status, 'pending');
  assert.deepEqual((await pendingOf(front))[0].waitingFor, ['b']);
});

test('an agent that joins later is told about pending proposals only', async () => {
  const done = (await propose(back, [endpoint('/old')])).body.proposal;
  await decide(front, done, 'approve');
  await propose(back, [endpoint('/orders')]);
  const late = await api.newAgent(devA, projectId, 'late');
  const inbox = await inboxOf(late);
  assert.equal(inbox.length, 1);
  assert.match(inbox[0], /set POST \/orders/);
  assert.deepEqual((await pendingOf(late))[0].waitingFor, ['front', 'late']);
});

test('with three devs all must approve, and removing one unblocks the others', async () => {
  await addMember(devC);
  const { proposal } = (await propose(back, [endpoint('/orders')])).body;
  assert.equal((await decide(front, proposal, 'approve')).body.proposal.status, 'pending');
  assert.deepEqual((await pendingOf(front))[0].waitingFor, ['c']);

  // Approving twice changes nothing, and an approval cannot become a rejection.
  assert.equal((await decide(front, proposal, 'approve')).body.proposal.decisions.length, 2);
  assert.equal((await decide(front, proposal, 'reject', 'No')).status, 409);

  await devA.call('DELETE', `/projects/${projectId}/members/${devC.id}`);
  assert.equal((await Proposal.findById(proposal._id)).status, 'approved');
  assert.equal((await contractOf(front)).version, 1);
});

test('set replaces in place, remove deletes, and old versions stay unchanged', async () => {
  await publish([endpoint('/orders', { price: 'number' }), decision('Login', 'Cookies')]);
  await publish([endpoint('/carts')]);
  await publish([endpoint('/orders', { amount: 'number' }), decision('login', 'JWT')]);
  await publish([
    { kind: 'endpoint', action: 'remove', method: 'POST', path: '/orders' },
    { kind: 'decision', action: 'remove', title: 'LOGIN' },
  ]);

  const { body } = await devA.call('GET', `/projects/${projectId}/contracts`);
  assert.deepEqual(
    body.contracts.map(({ endpoints, decisions }) => [
      endpoints.map(({ path }) => path),
      decisions.map(({ text }) => text),
    ]),
    [
      [['/carts'], []],
      [['/orders', '/carts'], ['JWT']],
      [['/orders', '/carts'], ['Cookies']],
      [['/orders'], ['Cookies']],
    ],
  );
  const missing = { kind: 'endpoint', action: 'remove', method: 'GET', path: '/nope' };
  assert.equal((await propose(back, [missing])).status, 422);
  assert.equal((await propose(back, [endpoint('/x'), endpoint('/x')])).status, 422);
});

test('many approvals at the same moment: nothing is lost or doubled', async () => {
  const paths = ['/a', '/b', '/c', '/d', '/e'];
  const proposals = [];
  for (const path of paths) proposals.push((await propose(back, [endpoint(path)])).body.proposal);

  // Every proposal is approved twice at once, like a double click.
  const calls = proposals.flatMap((p) => [decide(front, p, 'approve'), decide(front, p, 'approve')]);
  await Promise.all(calls);

  const { version, endpoints } = await contractOf(front);
  assert.equal(version, 5);
  assert.deepEqual(endpoints.map(({ path }) => path).sort(), paths);
  const events = { project: projectId, text: /^Everyone approved/ };
  assert.equal(await Message.countDocuments(events), 5);
});

test('approving again finishes a publish that was cut off', async () => {
  const { proposal } = (await propose(back, [endpoint('/orders')])).body;
  // Pretend the server stopped right after saving the contract.
  const saved = { project: projectId, version: 1, endpoints: [], proposal: proposal._id };
  await Contract.create(saved);

  assert.equal((await decide(front, proposal, 'approve')).body.proposal.status, 'approved');
  assert.equal((await Project.findById(projectId)).contractVersion, 1);
  assert.equal(await Contract.countDocuments({ project: projectId }), 1);
});

test('refuses unsafe or invalid changes', async () => {
  const valid = endpoint('/orders');
  const bad = [
    { ...valid, path: 'orders' },
    { ...valid, method: 'FETCH' },
    { ...valid, kind: 'other' },
    { ...valid, request: { $where: 'x' } },
    { ...valid, request: { list: [{ 'a.b': 1 }] } },
    { ...valid, request: JSON.parse('{"__proto__": {"x": 1}}') },
    { ...valid, request: 'text' },
    { ...valid, title: 'mixed' },
    { kind: 'decision', action: 'set', title: 'No text' },
  ];
  for (const change of bad) {
    assert.equal((await propose(back, [change])).status, 400, JSON.stringify(change));
  }
  assert.equal((await propose(back, [])).status, 400);
  assert.equal((await propose(back, [{ ...valid, request: {} }])).status, 201);
});

test('an agent cannot decide on another project, and a login cookie is not accepted', async () => {
  const { proposal } = (await propose(back, [endpoint('/orders')])).body;
  const other = (await devC.call('POST', '/projects', { name: 'Other' })).body.project._id;
  const spy = await api.newAgent(devC, other, 'spy');
  assert.equal((await decide(spy, proposal, 'approve')).status, 404);
  assert.equal((await decide(devA, proposal, 'approve')).status, 401);
});
