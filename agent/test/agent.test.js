// Run from agent/: node --test test/agent.test.js
// Needs MongoDB and "npm install" in server/. Uses the real API, MCP server and hook.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startTestApi } from '../../server/testing/startTestApi.js';
import { agentFolder, runHook } from '../testing/agentFolder.js';

let api;
let dev;
let otherDev;
let projectId;
let frontAgent;
let front;
let back;

before(async () => {
  api = await startTestApi('agent');
  [dev, otherDev] = await Promise.all(['a', 'b'].map(api.newDev));
});
after(() => api?.stop());

// Every test gets a fresh project with two devs, each with an agent in its own folder.
beforeEach(async () => {
  projectId = (await dev.call('POST', '/projects', { name: 'Shop' })).body.project._id;
  await dev.call('POST', `/projects/${projectId}/members`, { email: otherDev.email });
  frontAgent = await api.newAgent(dev, projectId, 'front');
  front = await agentFolder(api, frontAgent);
  back = await agentFolder(api, await api.newAgent(otherDev, projectId, 'back'));
});
afterEach(() => Promise.all([front, back].map((folder) => folder.remove())));

const proposal = (path = '/orders') => ({
  reason: 'Needed for checkout',
  changes: [{ kind: 'endpoint', action: 'set', method: 'POST', path, request: { amount: 'number' } }],
});
const idIn = ({ text }) => /with id ([\w-]+)\./.exec(text)[1];
const contractOf = async (tool) => JSON.parse((await tool('get_contract')).text);

// Proposes as this agent and lets its developer answer the dialog.
const propose = async (tool, input = proposal()) =>
  tool('ask_developer', { id: idIn(await tool('propose_change', input)) });

async function pendingId(tool) {
  return JSON.parse((await tool('list_proposals')).text)[0]._id;
}

test('offers its tools and explains the rules', async () => {
  const { client } = await front.connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    'ask_developer',
    'check_inbox',
    'get_contract',
    'list_proposals',
    'propose_change',
    'read_proposal',
    'reject_proposal',
    'send_message',
    'whoami',
  ]);
  assert.match(client.getInstructions(), /Only developers decide/);
});

test('full flow: both developers answer a dialog, both agents can build', async (t) => {
  const dialogs = [];
  const accept = (message) => {
    dialogs.push(message);
    return 'accept';
  };
  const [frontTool, backTool] = [await front.connect(accept), await back.connect(accept)];
  assert.match((await frontTool('whoami')).text, /front/);

  assert.match((await propose(backTool)).text, /waits for the other developers/);
  assert.match((await front.runHook()).context, /back proposed: set POST \/orders/);
  const id = await pendingId(frontTool);
  assert.match((await frontTool('read_proposal', { proposalId: id })).text, /back \(back\) proposes/);
  assert.match((await frontTool('ask_developer', { id })).text, /Everyone approved/);

  t.diagnostic(dialogs.join(' | '));
  assert.equal(dialogs.length, 2);
  assert.ok(dialogs.every((message) => message.includes('POST /orders')));
  assert.match((await backTool('check_inbox')).text, /Everyone approved.*version 1/);
  assert.equal((await backTool('check_inbox')).text, 'No new messages.');
  assert.equal((await contractOf(frontTool)).endpoints[0].path, '/orders');
});

test('nothing is approved without a yes in the dialog', async () => {
  let answer = 'decline';
  const [frontTool, backTool] = [await front.connect(() => answer), await back.connect(() => answer)];
  for (answer of ['decline', 'cancel']) await propose(backTool);
  assert.equal((await backTool('list_proposals')).text, '[]');

  answer = 'accept';
  await propose(backTool);
  const id = await pendingId(frontTool);
  const tooEarly = await frontTool('ask_developer', { id });
  assert.equal(tooEarly.isError, true); // the developer has not seen the text yet

  await frontTool('read_proposal', { proposalId: id });
  for (answer of ['decline', 'cancel']) await frontTool('ask_developer', { id });
  assert.equal(await pendingId(frontTool), id); // still waiting, not rejected

  const rejection = { proposalId: id, reason: 'Call it price' };
  for (answer of ['decline', 'cancel']) {
    assert.match((await frontTool('reject_proposal', rejection)).text, /Nothing was rejected/);
  }
  assert.equal(await pendingId(frontTool), id);
  answer = 'accept';
  await frontTool('reject_proposal', rejection);
  assert.match((await backTool('check_inbox')).text, /rejected.*Call it price/);
  assert.equal((await contractOf(backTool)).version, 0);
});

test('a rejection shows the changes and the reason, and needs a proposal that was shown', async (t) => {
  const dialogs = [];
  const accept = (message) => {
    dialogs.push(message);
    return 'accept';
  };
  const [frontTool, backTool] = [await front.connect(accept), await back.connect()];
  await propose(backTool);
  const rejection = { proposalId: await pendingId(frontTool), reason: 'No\n\n\u200bneed' };
  const tooEarly = await frontTool('reject_proposal', rejection);
  assert.equal(tooEarly.isError, true);
  assert.match(tooEarly.text, /read_proposal first/);
  assert.equal(dialogs.length, 0);

  await frontTool('read_proposal', { proposalId: rejection.proposalId });
  await frontTool('reject_proposal', rejection);
  t.diagnostic(dialogs[0]);
  assert.equal(dialogs[0], 'REJECT POST /orders?\nReason: No need');
  assert.equal((await frontTool('list_proposals')).text, '[]');
});

test('a client without dialogs cannot approve', async () => {
  const tool = await front.connect();
  tool.client.removeRequestHandler('elicitation/create');
  const result = await propose(tool).catch((err) => ({ isError: true, text: err.message }));
  assert.equal(result.isError, true, result.text);
  assert.equal((await tool('list_proposals')).text, '[]');
});

test('mistakes are found before the developer is asked', async (t) => {
  const tool = await front.connect(() => assert.fail('no dialog expected'));
  const invalid = await tool('propose_change', proposal('orders'));
  t.diagnostic(invalid.text);
  assert.equal(invalid.isError, true);
  assert.match(invalid.text, /changes\.0\.path: Must start with/);
});

test('the hook shows the full proposal to the developer', async () => {
  const tool = await front.connect();
  const { content } = await tool('propose_change', proposal());
  const input = {
    hook_event_name: 'PostToolUse',
    tool_name: 'mcp__handshake__propose_change',
    tool_response: content,
  };
  const shown = await front.runHook(input);
  assert.match(shown.output.systemMessage, /\+ POST \/orders\n.*amount/);
  assert.doesNotMatch(shown.output.systemMessage, /Next:/);

  // Together with a new message, both arrive.
  await (await back.connect())('send_message', { text: 'hello' });
  const both = await front.runHook(input);
  assert.match(both.output.systemMessage, /POST/);
  assert.match(both.context, /hello/);
  const other = await front.runHook({ ...input, tool_name: 'Bash' });
  assert.equal(other.output, null);
});

test('wake-up hook waits, then wakes Claude with the message', async () => {
  const waiter = back.wake();
  const early = await Promise.race([waiter.done, sleep(700, 'still waiting')]);
  assert.equal(early, 'still waiting');

  await (await front.connect())('send_message', { text: 'Which database?' });
  const { code, stderr } = await waiter.done;
  assert.equal(code, 2);
  assert.match(stderr, /Which database\?/);
  assert.equal((await back.runHook()).output, null); // it is marked as read
});

test('only the newest waiter of a session stays', async () => {
  const old = back.wake();
  await sleep(700);
  const newest = back.wake();
  assert.equal((await old.done).code, 0);
  newest.kill();
  await newest.done;
});

test('automatic wake-ups stop at the limit and start again after a typed prompt', async () => {
  const dir = join(back.dir, '.cache', 'handshake');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${process.pid}.wakes`), '19');
  const tool = await front.connect();

  await tool('send_message', { text: 'one' });
  assert.match((await back.wake().done).stderr, /wake-up 20 of 20/);
  await tool('send_message', { text: 'two' });
  assert.equal((await back.wake().done).code, 0); // not woken, the message waits

  await back.runHook({ prompt: '<task-notification>...' }); // shows "two", but nobody typed
  await tool('send_message', { text: 'three' });
  assert.equal((await back.wake().done).code, 0);

  await back.runHook({ prompt: 'continue' }); // shows "three"
  await tool('send_message', { text: 'four' });
  assert.equal((await back.wake().done).code, 2);
});

test('wake-up hook stops when the token is revoked', async () => {
  await dev.call('DELETE', `/projects/${projectId}/agents/${frontAgent.id}`);
  assert.equal((await front.wake().done).code, 0);
});

test('hook gives each message once, for both events', async () => {
  const tool = await front.connect();
  for (const event of ['UserPromptSubmit', 'PostToolUse']) {
    await tool('send_message', { text: `hello ${event}` });
    const first = await back.runHook({ hook_event_name: event });
    assert.equal(first.output.hookSpecificOutput.hookEventName, event);
    assert.match(first.context, new RegExp(`hello ${event}`));
    assert.equal((await back.runHook({ hook_event_name: event })).output, null);
  }
});

test('hook in a subagent leaves the message for the main conversation', async () => {
  const tool = await front.connect();
  await tool('send_message', { text: 'hello' });
  assert.equal((await back.runHook({ agent_id: 'sub1' })).output, null);
  assert.match((await back.runHook()).context, /hello/);
});

test('hook reports a revoked token once per prompt and never fails', async () => {
  await dev.call('DELETE', `/projects/${projectId}/agents/${frontAgent.id}`);
  const onPrompt = await front.runHook();
  assert.equal(onPrompt.code, 0);
  assert.match(onPrompt.output.systemMessage, /revoked/);
  const onTool = await front.runHook({ hook_event_name: 'PostToolUse' });
  assert.deepEqual([onTool.code, onTool.output], [0, null]);
});

test('hook gives up quickly when the server hangs, and is silent without a config', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'handshake-'));
  const silent = createServer(() => {}).listen(0, '127.0.0.1');
  try {
    assert.equal((await runHook(dir)).output, null);

    const url = `http://127.0.0.1:${silent.address().port}`;
    await writeFile(join(dir, '.handshake.json'), JSON.stringify({ url, token: 'hs_x' }));
    const started = Date.now();
    const { code, output } = await runHook(dir);
    assert.equal(code, 0);
    assert.match(output.systemMessage, /Cannot reach/);
    assert.ok(Date.now() - started < 5000);
  } finally {
    silent.closeAllConnections();
    silent.close();
    await rm(dir, { recursive: true, force: true });
  }
});
