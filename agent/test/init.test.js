// Run from agent/: node --test test/init.test.js
// Needs MongoDB and "npm install" in server/. Uses the real API, npm pack and npx.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text as readAll } from 'node:stream/consumers';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startTestApi } from '../../server/testing/startTestApi.js';

const AGENT_DIR = fileURLToPath(new URL('..', import.meta.url));
const INIT = join(AGENT_DIR, 'src', 'init.js');

let api;
let url;
let agent;
let dir;

before(async () => {
  api = await startTestApi('init');
  url = api.baseUrl.replace(/\/api$/, '');
  const dev = await api.newDev('a');
  const { body } = await dev.call('POST', '/projects', { name: 'Shop' });
  agent = await api.newAgent(dev, body.project._id, 'front');
});
after(() => api?.stop());
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'handshake-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

// Runs a command in the test folder and types `input`.
async function run(t, command, args, input, env = {}) {
  const child = spawn(command, args, { cwd: dir, env: { ...process.env, ...env } });
  child.stdin.on('error', () => {}); // the command may stop before it reads
  child.stdin.end(input);
  const [stdout, stderr, [code]] = await Promise.all([
    readAll(child.stdout),
    readAll(child.stderr),
    once(child, 'close'),
  ]);
  t.diagnostic(`exit ${code}: ${(stdout + stderr).trim()}`);
  assert.ok(!(stdout + stderr).includes(agent.token), 'the token is never printed');
  return { code, stdout, stderr };
}
const init = (t, input, address = url) =>
  run(t, process.execPath, [INIT, 'init', address], input);
const read = (name) => readFile(join(dir, name), 'utf8');
const readJson = async (name) => JSON.parse(await read(name));

test('sets up an empty folder, and a second run with Enter changes nothing', async (t) => {
  const { code, stdout } = await init(t, `${agent.token}\n`, `${url}/`);
  assert.equal(code, 0);
  assert.match(stdout, /Connected as front \(front\)/);
  assert.deepEqual(await readJson('.handshake.json'), { url, token: agent.token });
  assert.equal((await stat(join(dir, '.handshake.json'))).mode & 0o777, 0o600);
  assert.equal(
    await read('.gitignore'),
    '.handshake.json\n.claude/settings.local.json\n.mcp.json\n',
  );
  const [script] = (await readJson('.mcp.json')).mcpServers.handshake.args;
  assert.equal(script, join(AGENT_DIR, 'src', 'mcpServer.js'), 'a git checkout is used in place');
  assert.doesNotMatch(await read('.claude/settings.local.json'), /ABSOLUTE/);

  const files = ['.handshake.json', '.gitignore', '.mcp.json', '.claude/settings.local.json'];
  const first = await Promise.all(files.map(read));
  assert.equal((await init(t, '\n')).code, 0);
  assert.deepEqual(await Promise.all(files.map(read)), first);
});

test('keeps other MCP servers and does not hide a shared .mcp.json from git', async (t) => {
  await writeFile(join(dir, '.mcp.json'), '{"mcpServers": {"db": {"command": "db"}}}');
  const { code, stdout } = await init(t, `${agent.token}\n`);
  assert.equal(code, 0);
  assert.match(stdout, /Do not commit/);
  assert.deepEqual(Object.keys((await readJson('.mcp.json')).mcpServers), ['db', 'handshake']);
  assert.doesNotMatch(await read('.gitignore'), /mcp\.json/);
});

test('a failed run changes no file', async (t) => {
  const failures = [
    ['wrong token', 'hs_wrong\n', url, /revoked/],
    ['not a token', 'abc\n', url, /"token"/],
    ['no token', '\n', url, /"token"/],
    ['no input', '', url, /Cancelled/],
    ['wrong address', `${agent.token}\n`, 'http://127.0.0.1:1', /Cannot reach/],
    ['no address', `${agent.token}\n`, 'localhost', /"url"/],
  ];
  for (const [name, input, address, message] of failures) {
    t.diagnostic(name);
    const { code, stderr } = await init(t, input, address);
    assert.equal(code, 1);
    assert.match(stderr, message);
    assert.deepEqual(await readdir(dir), []);
  }

  await mkdir(join(dir, '.claude'));
  await writeFile(join(dir, '.claude', 'settings.local.json'), '{ broken');
  const { code, stderr } = await init(t, `${agent.token}\n`);
  assert.equal(code, 1);
  assert.match(stderr, /settings\.local\.json is not valid JSON/);
  assert.deepEqual(await readdir(dir), ['.claude']);
  assert.equal(await read('.claude/settings.local.json'), '{ broken');
});

test('without an address it shows how to use it', async (t) => {
  const { code, stderr } = await run(t, process.execPath, [INIT], '');
  assert.equal(code, 2);
  assert.match(stderr, /Usage/);
});

test('npx installs the package from a URL, and the installed MCP server and hook start', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'handshake-npx-'));
  const { stdout } = await promisify(execFile)(
    'npm',
    ['pack', '--json', '--pack-destination', work],
    { cwd: AGENT_DIR, maxBuffer: 10_000_000 },
  );
  const { filename, version } = JSON.parse(stdout)[0];
  const web = createServer(async (_req, res) => res.end(await readFile(join(work, filename))));
  web.listen(0, '127.0.0.1');
  await once(web, 'listening');
  t.after(async () => {
    web.close();
    await rm(work, { recursive: true, force: true });
  });

  // The registry address does not work, which proves that the package brings its libraries.
  const env = {
    HOME: work,
    npm_config_cache: join(work, 'cache'),
    npm_config_registry: 'http://127.0.0.1:1',
    npm_config_update_notifier: 'false',
    npm_config_fetch_retries: '0',
  };
  const address = `http://127.0.0.1:${web.address().port}/${filename}`;
  const { code } = await run(t, 'npx', ['-y', address, 'init', url], `${agent.token}\n`, env);
  assert.equal(code, 0);

  // Remove the npx cache: the installed copy must work without it.
  await rm(join(work, 'cache'), { recursive: true, force: true });
  const { command, args } = (await readJson('.mcp.json')).mcpServers.handshake;
  assert.equal(args[0], join(work, '.handshake', `agent-${version}`, 'src', 'mcpServer.js'));
  const hello = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    },
  };
  const server = await run(t, command, args, `${JSON.stringify(hello)}\n`, env);
  assert.equal(JSON.parse(server.stdout.split('\n')[0]).result.serverInfo.name, 'handshake');

  const [group] = (await readJson('.claude/settings.local.json')).hooks.UserPromptSubmit;
  const [hook] = group.hooks;
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit' });
  assert.equal((await run(t, hook.command, hook.args, input, env)).code, 0);
});
