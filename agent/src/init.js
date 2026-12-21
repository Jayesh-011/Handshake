#!/usr/bin/env node
// Connects the current folder to Handshake: npx -y <server>/api/downloads/<package> init <server>
import { chmod, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';
import { checkConfig, CONFIG_FILE, loadConfig } from './config.js';
import { debug } from './debug.js';
import { mergeIgnore, mergeMcp, mergeSettings } from './mergeConfig.js';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url)).replace(/[/\\]$/, '');
const PLACEHOLDER = '/ABSOLUTE/PATH/TO/Handshake/agent';
const MCP_FILE = '.mcp.json';
const SETTINGS_FILE = join('.claude', 'settings.local.json');

// Returns '' when the file does not exist.
async function readText(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

async function readJson(name) {
  const text = await readText(name);
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${name} is not valid JSON. Fix it and run this again. Nothing was changed.`);
  }
}

const writeJson = (path, value, mode) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode });

// Asks for the token without showing it. Also works when the token is piped in.
function askToken(question) {
  process.stdout.write(question);
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = Boolean(process.stdin.isTTY);
  const input = createInterface({ input: process.stdin, output: hidden, terminal });
  return new Promise((resolve, reject) => {
    input.once('line', (line) => {
      resolve(line.trim());
      input.close();
    });
    // After an answer the promise is settled already, so this only matters for Ctrl+C.
    input.once('close', () => {
      process.stdout.write('\n');
      reject(new Error('Cancelled. Nothing was changed.'));
    });
  });
}

// npx keeps packages in a cache that can be cleaned at any time, so copy the code to a fixed place.
// Each version has its own folder, because other projects may use another Handshake server.
// A git checkout is used where it is.
async function installAgent() {
  if (basename(dirname(PACKAGE_DIR)) !== 'node_modules') return PACKAGE_DIR;

  const { version } = JSON.parse(await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'));
  const target = join(homedir(), '.handshake', `agent-${version}`);
  const fresh = `${target}.new-${process.pid}`;
  debug('installAgent', 'copy to:', target);
  await mkdir(dirname(target), { recursive: true });
  try {
    await cp(PACKAGE_DIR, fresh, { recursive: true });
    await rm(target, { recursive: true, force: true });
    await rename(fresh, target);
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
  return target;
}

// Reads an example file and puts the real path into it.
async function readExample(name, agentDir) {
  const text = await readFile(join(PACKAGE_DIR, 'examples', name), 'utf8');
  return JSON.parse(text, (_key, value) =>
    typeof value === 'string' ? value.replace(PLACEHOLDER, () => agentDir) : value,
  );
}

async function init(serverUrl) {
  debug('init', 'in:', serverUrl);
  const url = serverUrl.replace(/\/+$/, '');
  console.log(`Connecting this folder to Handshake: ${process.cwd()}`);

  // Read everything first, so that a broken file stops us before the first change.
  const [mcp, settings, ignore] = await Promise.all([
    readJson(MCP_FILE),
    readJson(SETTINGS_FILE),
    readText('.gitignore'),
  ]);
  const old = await loadConfig(process.cwd()).catch(() => null);
  const oldToken = old?.url === url ? old.token : '';

  const hint = oldToken ? ', Enter keeps the current one' : '';
  const token = (await askToken(`Agent token (hidden${hint}): `)) || oldToken;
  const config = checkConfig({ url, token });
  const { agent } = await createApi(config)('GET', '/me');

  const agentDir = await installAgent();
  const newMcp = mergeMcp(mcp, await readExample('mcp.json', agentDir));
  const newSettings = mergeSettings(settings, await readExample('settings.json', agentDir));
  // A team may share its .mcp.json in git, so ignore it only when Handshake is alone in it.
  const mcpIsOurs = Object.keys(newMcp.mcpServers).length === 1;
  const secret = [CONFIG_FILE, '.claude/settings.local.json', ...(mcpIsOurs ? [MCP_FILE] : [])];

  // .gitignore comes first, so the token is never in a file that git would add.
  await writeFile('.gitignore', mergeIgnore(ignore, secret));
  await writeJson(CONFIG_FILE, config, 0o600);
  await chmod(CONFIG_FILE, 0o600); // the file may be older than this run
  await writeJson(MCP_FILE, newMcp);
  await mkdir('.claude', { recursive: true });
  await writeJson(SETTINGS_FILE, newSettings);

  if (!mcpIsOurs) {
    console.log(`Do not commit the "handshake" entry in ${MCP_FILE}: its path is only on this PC.`);
  }
  console.log(`Connected as ${agent.name} (${agent.role}).`);
  console.log('Next: start claude in this folder and accept the handshake server.');
  debug('init', 'out:', agentDir);
}

const [command, serverUrl, ...rest] = process.argv.slice(2);
if (command !== 'init' || !serverUrl || rest.length > 0) {
  console.error('Usage: handshake-agent init <address of the Handshake server>');
  process.exitCode = 2;
} else {
  try {
    await init(serverUrl);
  } catch (err) {
    debug('init', 'failed:', err.stack);
    console.error(err.message);
    process.exitCode = 1;
  }
}
