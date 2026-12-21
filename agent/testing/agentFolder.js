import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text as readAll } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const srcFile = (name) => fileURLToPath(new URL(`../src/${name}`, import.meta.url));

// Starts a hook the way Claude Code does. HOME keeps its session notes inside the test folder.
function startHook(file, dir, input) {
  const child = spawn(process.execPath, [srcFile(file)], {
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir },
  });
  child.stdin.end(JSON.stringify(input));
  return child;
}

// Runs the inbox hook: JSON on stdin, JSON on stdout.
export async function runHook(dir, input = {}) {
  const child = startHook('inboxHook.js', dir, { hook_event_name: 'UserPromptSubmit', ...input });
  const [stdout, stderr, [code]] = await Promise.all([
    readAll(child.stdout),
    readAll(child.stderr),
    once(child, 'close'),
  ]);
  const output = stdout ? JSON.parse(stdout) : null;
  return { code, stderr, output, context: output?.hookSpecificOutput?.additionalContext };
}

// Starts the wake-up hook. `done` becomes { code, stderr } when it stops.
export function startWakeHook(dir, input = { hook_event_name: 'Stop' }) {
  const child = startHook('wakeHook.js', dir, input);
  const done = Promise.all([readAll(child.stderr), once(child, 'close')]).then(
    ([stderr, [code]]) => ({ code, stderr }),
  );
  return { done, kill: () => child.kill() };
}

// Makes a temporary project folder for one agent, like a developer would have.
export async function agentFolder(api, { token }) {
  const dir = await mkdtemp(join(tmpdir(), 'handshake-'));
  const url = api.baseUrl.replace(/\/api$/, '');
  await writeFile(join(dir, '.handshake.json'), JSON.stringify({ url, token }));
  const clients = [];

  return {
    dir,
    runHook: (input) => runHook(dir, input),

    wake: (input) => startWakeHook(dir, input),

    // Starts the real MCP server in this folder. Returns a function that calls its tools.
    // `answer` plays the developer: it gets the dialog text and returns "accept" or "decline".
    async connect(answer = () => 'accept') {
      const client = new Client(
        { name: 'handshake-test', version: '1.0.0' },
        { capabilities: { elicitation: { form: {} } } },
      );
      client.setRequestHandler('elicitation/create', async ({ params }) => ({
        action: answer(params.message),
        content: {},
      }));
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [srcFile('mcpServer.js')],
          cwd: dir,
        }),
      );
      clients.push(client);
      const callTool = async (name, args = {}) => {
        const { content, isError = false } = await client.callTool({ name, arguments: args });
        return { text: content.map(({ text }) => text).join('\n'), content, isError };
      };
      return Object.assign(callTool, { client });
    },

    async remove() {
      await Promise.all(clients.map((client) => client.close()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}
