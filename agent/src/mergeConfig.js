// Adds Handshake to the config files of Claude Code. Everything else in them stays as it is.
import { debug } from './debug.js';

const OUR_HOOK = /[/\\](inboxHook|wakeHook)\.js$/;
const isOurs = (hook) => (hook.args ?? []).some((arg) => OUR_HOOK.test(arg));

// `mcp` is the content of .mcp.json, `ours` is examples/mcp.json with the real path.
export function mergeMcp(mcp, ours) {
  const mcpServers = { ...mcp.mcpServers, ...ours.mcpServers };
  debug('mergeMcp', 'out:', Object.keys(mcpServers));
  return { ...mcp, mcpServers };
}

// `settings` is the content of .claude/settings.local.json, `ours` is examples/settings.json.
// Handshake hooks from an earlier run are replaced, so nothing runs twice.
export function mergeSettings(settings, ours) {
  const permissions = { ...settings.permissions };
  for (const [kind, rules] of Object.entries(ours.permissions)) {
    permissions[kind] = [...new Set([...(permissions[kind] ?? []), ...rules])];
  }

  const hooks = { ...settings.hooks };
  for (const [event, groups] of Object.entries(ours.hooks)) {
    const others = (hooks[event] ?? [])
      .map((group) => ({ ...group, hooks: group.hooks.filter((hook) => !isOurs(hook)) }))
      .filter((group) => group.hooks.length > 0);
    hooks[event] = [...others, ...groups];
  }
  debug('mergeSettings', 'out:', Object.keys(hooks));
  return { ...settings, permissions, hooks };
}

// Adds the missing lines to the text of a .gitignore file.
export function mergeIgnore(text, lines) {
  const present = new Set(text.split(/\r?\n/).map((line) => line.trim().replace(/^\//, '')));
  const missing = lines.filter((line) => !present.has(line));
  debug('mergeIgnore', 'adds:', missing);
  if (missing.length === 0) return text;
  const start = text && !text.endsWith('\n') ? `${text}\n` : text;
  return `${start}${missing.join('\n')}\n`;
}
