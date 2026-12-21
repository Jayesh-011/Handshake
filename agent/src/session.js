// Small notes about one running Claude Code session. Hooks are separate processes,
// so they share these notes as files. The parent process of every hook is Claude Code itself.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DIR = join(homedir(), '.cache', 'handshake');

async function write(name, value) {
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  await writeFile(join(DIR, `${process.ppid}.${name}`), String(value));
}
const read = (name) => readFile(join(DIR, `${process.ppid}.${name}`), 'utf8').catch(() => '');

// Only the newest waiter of a session may wake it.
export const setWaiter = (id) => write('waiter', id);
export const isWaiter = async (id) => (await read('waiter')) === id;

// How often messages woke the session since the developer last typed something.
export const getWakes = async () => Number(await read('wakes'));
export const setWakes = (count) => write('wakes', count);
export const resetWakes = () => setWakes(0);
