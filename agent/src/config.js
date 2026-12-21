import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { debug } from './debug.js';

export const CONFIG_FILE = '.handshake.json';

// Claude Code sets CLAUDE_PROJECT_DIR. Other MCP clients start us in the project folder.
export const projectDir = () => process.env.CLAUDE_PROJECT_DIR || process.cwd();

// Reads { url, token } from the project folder. Returns null when the project has no such file.
export async function loadConfig(dir = projectDir()) {
  let raw;
  try {
    raw = await readFile(join(dir, CONFIG_FILE), 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    debug('loadConfig', 'out: no config in', dir);
    return null;
  }

  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    // The original error can quote the file, and the file holds the token.
    throw new Error(`${CONFIG_FILE} is not valid JSON`);
  }
  const checked = checkConfig(config);
  debug('loadConfig', 'out:', checked.url);
  return checked;
}

// Returns { url, token } without a slash at the end of the url. Throws when one of them is wrong.
export function checkConfig(config) {
  const { url, token } = config ?? {};
  if (!/^https?:\/\//.test(url ?? '')) throw new Error(`"url" in ${CONFIG_FILE} must be a web address`);
  if (!/^hs_\S+$/.test(token ?? '')) throw new Error(`"token" in ${CONFIG_FILE} must be an agent token`);
  return { url: url.replace(/\/+$/, ''), token };
}
