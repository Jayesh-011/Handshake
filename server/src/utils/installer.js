import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { debug } from './debug.js';

const AGENT_DIR = fileURLToPath(new URL('../../../agent', import.meta.url));
export const DOWNLOADS_DIR = join(AGENT_DIR, 'dist');
export const DOWNLOADS_PATH = '/api/downloads';

// The address path of the agent package, or null when "npm run build" did not run in agent/.
// The version is part of the name, because npx can reuse an old copy of the same address.
export function installerPath(agentDir = AGENT_DIR) {
  const { version } = JSON.parse(readFileSync(join(agentDir, 'package.json'), 'utf8'));
  const file = `handshake-agent-${version}.tgz`;
  const path = existsSync(join(agentDir, 'dist', file)) ? `${DOWNLOADS_PATH}/${file}` : null;
  debug('installerPath', 'out:', path);
  return path;
}
