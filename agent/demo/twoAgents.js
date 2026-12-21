// Run from agent/: npm run demo   (needs MongoDB and "npm install" in server/)
// Two agents agree on an API and two developers approve it. No AI model is used: this script
// plays both agents and developers, but the API, MCP servers and hooks are the real ones.
import { startTestApi } from '../../server/testing/startTestApi.js';
import { agentFolder } from '../testing/agentFolder.js';

const say = (who, text) => console.log(`\n[${who}]\n${text}`);

const api = await startTestApi('demo');
const folders = [];
try {
  const [asha, ben] = await Promise.all(['asha', 'ben'].map(api.newDev));
  const { project } = (await asha.call('POST', '/projects', { name: 'Shop' })).body;
  await asha.call('POST', `/projects/${project._id}/members`, { email: ben.email });

  async function newAgent(dev, name) {
    const folder = await agentFolder(api, await api.newAgent(dev, project._id, name));
    folders.push(folder);
    return folder;
  }
  const frontend = await newAgent(asha, 'frontend');
  const backend = await newAgent(ben, 'backend');
  const developer = (name) => (dialog) => {
    say(`dialog for developer ${name}`, `${dialog}\n-> accept`);
    return 'accept';
  };
  const front = await frontend.connect(developer('Asha'));
  const back = await backend.connect(developer('Ben'));

  const idle = backend.wake();
  const question = { text: 'Checkout needs to create an order. Which field holds the price?' };
  say('frontend agent: send_message', (await front('send_message', question)).text);
  say('backend session was idle and is woken with', (await idle.done).stderr);

  const proposal = {
    reason: 'Checkout needs a way to create orders',
    changes: [
      {
        kind: 'endpoint',
        action: 'set',
        method: 'POST',
        path: '/orders',
        request: { amount: 'number', currency: 'string' },
        response: { id: 'string' },
      },
      { kind: 'decision', action: 'set', title: 'Login', text: 'JWT in an httpOnly cookie' },
    ],
  };
  const draft = (await back('propose_change', proposal)).text;
  say('backend agent: propose_change', draft);
  const [, draftId] = /with id ([\w-]+)/.exec(draft);
  say('backend agent: ask_developer', (await back('ask_developer', { id: draftId })).text);

  const [{ _id: id }] = JSON.parse((await front('list_proposals')).text);
  say('frontend agent: read_proposal', (await front('read_proposal', { proposalId: id })).text);
  say('frontend agent: ask_developer', (await front('ask_developer', { id })).text);

  say('backend session is woken with', (await backend.wake().done).stderr);
  say('backend agent: get_contract', (await back('get_contract')).text);
} finally {
  await Promise.all(folders.map((folder) => folder.remove()));
  await api.stop();
}
