// Claude Code starts this file in the background when a session starts and after every answer.
// It waits for a message. Exit code 2 then wakes Claude, and Claude reads what is on stderr.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { text as readAll } from 'node:stream/consumers';
import { createApi } from './api.js';
import { loadConfig } from './config.js';
import { deliverInbox } from './inbox.js';
import { getWakes, isWaiter, resetWakes, setWaiter, setWakes } from './session.js';

const POLL_MS = 2000;
// Stops two agents from answering each other forever while nobody is watching.
const MAX_WAKES = 20;
const LAST_WAKE =
  `\nThis was automatic wake-up ${MAX_WAKES} of ${MAX_WAKES}. Tell your developer that new ` +
  'messages will wait until they type something.';

const print = (output) =>
  new Promise((resolve, reject) => {
    process.stderr.write(output, (err) => (err ? reject(err) : resolve()));
  });

// Returns true when a message was shown and Claude should wake up.
async function waitForMessage(call, wakes) {
  const id = randomUUID();
  const claude = process.ppid;
  await setWaiter(id);

  // Stop when Claude Code has closed, or when a newer waiter has taken over.
  while (process.ppid === claude && (await isWaiter(id))) {
    let shown = false;
    try {
      await deliverInbox(call, async (text) => {
        await print(wakes + 1 === MAX_WAKES ? text + LAST_WAKE : text);
        shown = true;
      });
    } catch (err) {
      if (err.status === 401) return false; // the token was revoked
      // Otherwise the server is down for a moment, so keep trying.
    }
    if (shown) return true;
    await sleep(POLL_MS);
  }
  return false;
}

const { hook_event_name: event, source } = JSON.parse(await readAll(process.stdin));
const config = await loadConfig();
if (config) {
  // "compact" happens in the middle of a session, so it is not a fresh start.
  if (event === 'SessionStart' && source !== 'compact') await resetWakes();

  const wakes = await getWakes();
  if (wakes < MAX_WAKES && (await waitForMessage(createApi(config), wakes))) {
    await setWakes(wakes + 1);
    process.exitCode = 2;
  }
}
