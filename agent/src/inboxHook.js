// Claude Code runs this file on every prompt and after every tool call.
// It adds unread messages to what Claude sees, and shows proposals to the developer.
// It must never break or slow down a session.
import { text as readAll } from 'node:stream/consumers';
import { createApi } from './api.js';
import { loadConfig } from './config.js';
import { debug } from './debug.js';
import { deliverInbox } from './inbox.js';
import { resetWakes } from './session.js';

const TIMEOUT_MS = 2000;
// Claude Code sends a wake-up from wakeHook.js as a prompt that starts like this.
const WAKE_UP = '<task-notification>';
const SHOWS_PROPOSAL = /^mcp__handshake__(propose_change|read_proposal)$/;

// Waits until the text has left this process, so messages are not marked as read too early.
const print = (output) =>
  new Promise((resolve, reject) => {
    process.stdout.write(JSON.stringify(output), (err) => (err ? reject(err) : resolve()));
  });

// The full proposal, for the developer's eyes. Claude Code prints it, so the model cannot
// change or shorten it.
function proposalText({ tool_name: tool, tool_response: response }) {
  if (!SHOWS_PROPOSAL.test(tool ?? '')) return undefined;
  const content = Array.isArray(response) ? response : response?.content;
  return content?.[0]?.text;
}

const input = JSON.parse(await readAll(process.stdin));
const { hook_event_name: event, agent_id: subagent } = input;
debug('inboxHook', 'in:', event, subagent ? 'subagent' : 'main');

const systemMessage = proposalText(input);
let printed = false;
try {
  const config = await loadConfig();
  // A subagent would take the message and the main conversation would never see it.
  if (config && !subagent) {
    const typed = event === 'UserPromptSubmit' && !input.prompt?.startsWith(WAKE_UP);
    if (typed) await resetWakes();
    await deliverInbox(createApi(config, { timeoutMs: TIMEOUT_MS }), async (additionalContext) => {
      await print({
        systemMessage,
        hookSpecificOutput: { hookEventName: event, additionalContext },
      });
      printed = true;
    });
  }
} catch (err) {
  debug('inboxHook', 'failed:', err.message);
  // Tell the developer once per prompt, not after every tool call.
  if (!printed && event === 'UserPromptSubmit') {
    await print({ systemMessage: `Handshake inbox not checked: ${err.message}` });
    printed = true;
  }
}
if (!printed && systemMessage) await print({ systemMessage });
