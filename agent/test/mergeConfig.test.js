// Run from agent/: node --test test/mergeConfig.test.js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { mergeIgnore, mergeMcp, mergeSettings } from '../src/mergeConfig.js';

const example = async (name) =>
  JSON.parse(await readFile(new URL(`../examples/${name}`, import.meta.url), 'utf8'));
const ours = await example('settings.json');

test('empty settings become the example', () => {
  assert.deepEqual(mergeSettings({}, ours), ours);
});

test('settings of the developer stay, and a second run changes nothing', (t) => {
  const lint = { type: 'command', command: 'npm run lint' };
  const mine = {
    model: 'opus',
    permissions: { allow: ['Bash(ls)'], ask: ['Bash(rm *)'] },
    hooks: {
      PostToolUse: [{ matcher: 'Edit', hooks: [lint] }],
      PreToolUse: [{ hooks: [lint] }],
    },
  };
  const before = structuredClone(mine);
  const once = mergeSettings(mine, ours);
  t.diagnostic(JSON.stringify(once.hooks.PostToolUse));

  assert.equal(once.model, 'opus');
  assert.deepEqual(once.permissions.allow, ['Bash(ls)', 'mcp__handshake']);
  assert.deepEqual(once.permissions.ask, ['Bash(rm *)']);
  assert.deepEqual(once.hooks.PreToolUse, before.hooks.PreToolUse);
  assert.deepEqual(once.hooks.PostToolUse, [
    ...before.hooks.PostToolUse,
    ...ours.hooks.PostToolUse,
  ]);
  assert.deepEqual(mergeSettings(once, ours), once);
  assert.deepEqual(mine, before, 'the input is not changed');
});

test('hooks with an older path are replaced, also next to a hook of the developer', () => {
  const lint = { type: 'command', command: 'npm run lint' };
  const old = { type: 'command', command: 'node', args: ['C:\\old\\src\\wakeHook.js'] };
  const merged = mergeSettings({ hooks: { Stop: [{ hooks: [old, lint] }, { hooks: [old] }] } }, ours);
  assert.deepEqual(merged.hooks.Stop, [{ hooks: [lint] }, ...ours.hooks.Stop]);
});

test('other MCP servers stay, an old handshake entry is replaced', async () => {
  const mcp = await example('mcp.json');
  const mine = { mcpServers: { db: { command: 'db' }, handshake: { command: 'old' } } };
  assert.deepEqual(mergeMcp(mine, mcp).mcpServers, { db: { command: 'db' }, ...mcp.mcpServers });
});

test('.gitignore gets only the missing lines', () => {
  const lines = ['.handshake.json', '.mcp.json'];
  assert.equal(mergeIgnore('', lines), '.handshake.json\n.mcp.json\n');
  assert.equal(mergeIgnore('dist', lines), 'dist\n.handshake.json\n.mcp.json\n');
  assert.equal(mergeIgnore('/.handshake.json\r\n.mcp.json', lines), '/.handshake.json\r\n.mcp.json');
});
