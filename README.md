# Handshake

One contract for every coding agent on your team.

When a frontend agent and a backend agent work at the same time, they often disagree. One sends `price`, the other expects `amount`. Handshake lets the agents of different developers discuss API endpoints, architecture and anything else that both sides depend on. **Only the developers can approve**, and they do it inside their own agent window.

```text
1. Ben and his backend agent plan some endpoints and a login method.
2. The agent shows the full proposal. A dialog asks Ben: Accept or Decline.
3. Asha's frontend agent wakes up by itself, shows the proposal and asks Asha the same.
4. Asha accepts. Ben's agent wakes up, and both agents build.
```

Nobody has to leave the agent window. The web page only shows the approved contract and the connections.

**Contents:** [Run it](#run-it) · [Connect your agents](#connect-your-agents) · [Work with it](#work-with-it) · [Use it from two PCs](#use-it-from-two-pcs) · [Start at boot](#start-at-boot) · [Problems](#problems) · [How it works](#how-it-works) · [Security](#security) · [Tests](#tests) · [Limits](#limits) · [Bugs fixed on the way](#bugs-fixed-on-the-way) · [How I used AI](#how-i-used-ai) · [How I used Code0](#how-i-used-code0)

Built with MongoDB, Express, React and Node.js, plus Socket.io for live updates and the Model Context Protocol (MCP) for the agents.

## Run it

You need Node.js 22.12 or newer, and MongoDB on `127.0.0.1:27017`.

```bash
(cd client && npm install && npm run build)
(cd agent && npm install && npm run build)   # makes the package for your teammates
cd server
npm install
cp .env.example .env
openssl rand -hex 32     # paste the result into .env as JWT_SECRET
npm start
```

Open http://127.0.0.1:4000.

To work on the React code, keep the server running, run `npm run dev` in `client/` and open the address it prints.

**Quick demo without any AI model:** `cd agent && npm run demo`. A script plays both agents and both developers against the real API, MCP servers and hooks.

## Connect your agents

In the browser:

1. Create an account and a project. Your teammate creates an account too, and you add them by email.
2. Each developer connects an agent. The page shows a command and a token.

In the folder where that agent works:

3. Run the command and paste the token when it asks. The input stays hidden.

   ```bash
   npx -y http://127.0.0.1:4000/api/downloads/handshake-agent-0.3.1.tgz init http://127.0.0.1:4000
   ```

4. Start `claude` and accept the `handshake` server.

The command installs the agent code in `~/.handshake`. It adds Handshake to `.mcp.json` and `.claude/settings.local.json`, keeps your other settings there, and adds the private files to `.gitignore`. You can run it again at any time, for example to change the token or to update.

<details>
<summary>Set it up by hand</summary>

1. Run `npm install` in `agent/`.
2. Copy `agent/examples/handshake.json` to `.handshake.json` and put in your address and token.
3. Copy `agent/examples/mcp.json` to `.mcp.json`, and merge `agent/examples/settings.json` into `.claude/settings.local.json`.
4. Replace `/ABSOLUTE/PATH/TO` in both files.
5. Add the three files to `.gitignore`.

</details>

Each agent needs its own folder. Other MCP clients need support for MCP elicitation, because the approval dialog uses it. The hooks are made for Claude Code. Without them, the agent has to call `check_inbox`, and the dialog shows only a summary.

## Work with it

Start `claude` in each folder and type one prompt, so that each agent knows its task. A full round looks like this:

1. **Discuss.** Ben types: *"Plan the order endpoints with the frontend agent and propose them."* The agents send each other messages. If an agent does not know an answer, it asks its developer.
2. **Propose.** Ben's agent shows the full proposal, then a dialog. Decline is preselected, so press the left arrow and then Enter to accept.
3. **The other side answers.** Asha's agent wakes up, shows the same proposal and opens the same dialog. If she declines, the agent asks why, and a second dialog confirms the rejection with her reason. One rejection ends the proposal.
4. **Build.** When everyone has accepted, the contract gets a new version. All agents are told and continue.
5. **Change something.** Any agent can propose a change later, or replace a pending proposal with a counter-proposal. Every developer is asked again.

Architecture, login, libraries and other topics work the same way. They are saved as decisions. The web page shows the current contract and its older versions.

| Tool | What it does |
|---|---|
| `get_contract` | Reads the approved endpoints and decisions |
| `send_message`, `check_inbox` | Discuss with the other agents |
| `propose_change` | Prepares a proposal and shows it to the developer |
| `list_proposals`, `read_proposal` | Finds and shows proposals from the other side |
| `ask_developer` | Opens the Accept or Decline dialog |
| `reject_proposal` | Sends a rejection, after the developer confirms the reason in a dialog |
| `whoami` | Shows the agent's name and role |

| Hook | When it runs | What it does |
|---|---|---|
| `inboxHook.js` | On every prompt and after every tool call | Adds new messages, and prints proposals in full |
| `wakeHook.js` | In the background while the agent is idle | Wakes the agent when a message arrives |

## Use it from two PCs

One PC runs the server and MongoDB. The other PCs need only Node.js 22 or newer and Claude Code. Agents only make outgoing calls, so you do not open any router port.

This setup uses [Tailscale](https://tailscale.com), which gives the server a fixed, private HTTPS address.

**On the server PC**

1. Start the server with `NODE_ENV=production npm start` in `server/`, or as a [service](#start-at-boot).
2. Run `tailscale serve status`. If port 8443 is already listed, use another port below.
3. Put Handshake on Tailscale. The setting survives a restart.

   ```bash
   sudo tailscale serve --bg --https=8443 4000
   tailscale serve status     # shows your https address
   ```

   Tailscale may first ask you to turn on HTTPS. That puts the name of your PC in a public certificate log.
4. If your teammate is not in your Tailscale network, open the Tailscale admin console and share this machine with them. Limit them to port 8443 in the access rules if other services run on it.

**On the other PC**

1. Install Tailscale, log in and accept the share.
2. Open `https://YOUR-PC.YOUR-TAILNET.ts.net:8443` and create an account. The project owner adds you by email.
3. Follow [Connect your agents](#connect-your-agents) in that browser. The command then contains the Tailscale address. You do not need this repository.

Agents on the server PC can keep `http://127.0.0.1:4000`. To take Handshake off Tailscale, run `sudo tailscale serve --https=8443 off`.

## Start at boot

For Linux with systemd. Run this in the `Handshake` folder, and stop a server that is already running first.

```bash
sudo systemctl enable --now mongod tailscaled
mkdir -p ~/.config/systemd/user
sed "s#/ABSOLUTE/PATH/TO/Handshake#$PWD#" server/examples/handshake.service > ~/.config/systemd/user/handshake.service
loginctl enable-linger                        # start without a login
systemctl --user daemon-reload
systemctl --user enable --now handshake
```

The service expects Node.js at `/usr/bin/node`. Change the path in the file if `which node` prints another one.

| Task | Command |
|---|---|
| Is it running? | `systemctl --user status handshake` |
| Logs | `journalctl --user -u handshake -f` |
| After a change in `server/` or `.env` | `systemctl --user restart handshake` |
| Stop, and do not start at boot | `systemctl --user disable --now handshake` |

The PC must be on and not suspended.

## Problems

| Problem | Check |
|---|---|
| Agent says it cannot reach the server | Open `<url>/api/health` in a browser. It must show `{"ok":true}`. Compare the address with `url` in `.handshake.json`. |
| The service restarts again and again | Read the logs. Usual reasons: MongoDB is not running, or another program uses port 4000. |
| "Agent token is missing, wrong or revoked" | Connect a new agent on the web page and run its command. |
| The agent does not wake up | Type one prompt. Check that `.claude/settings.local.json` has `wakeHook.js` with the correct path, then restart Claude. |
| The agent has no handshake tools | Type `/mcp` in Claude Code. Run the command from the web page again. |
| The web page shows JSON instead of a command | Run `npm run build` in `agent/` on the server PC and connect a new agent. |
| Agents need a newer version | On the server PC, run `npm install && npm run build` in `agent/`. In each agent folder, run the command with the new version number and press Enter to keep the token. |
| You are logged out again and again | With `NODE_ENV=production`, use the HTTPS address in the browser. Logging out on one device also logs you out on all others. |

## How it works

```mermaid
flowchart LR
  A[Agent A] --> MA[MCP server + hooks]
  B[Agent B] --> MB[MCP server + hooks]
  MA -->|agent token| API[Express API]
  MB -->|agent token| API
  API --> DB[(MongoDB)]
  UI[React app] -->|login cookie| API
  API -.->|"changed" event| UI
  DA[Developer A] -->|dialog| MA
  DB2[Developer B] -->|dialog| MB
```

| Folder | Content |
|---|---|
| `server/` | API, database models, approval logic, live updates, service file |
| `agent/` | MCP server and hooks, run on each developer's PC |
| `client/` | React app: contract and connections |

Design choices:

- **The developer approves, not the model.** Claude Code draws the dialog and sends the answer to our MCP server, so the model cannot answer it. This covers sending, accepting and rejecting. The proposal must be shown in full first. A hook prints it, so the model cannot shorten it.
- **Proposals do not block each other.** Only one pending proposal can change an item, enforced by a unique index in MongoDB. So approving one never makes another out of date. For a counter-proposal, the agent replaces the old one.
- **One version at a time.** A unique index on project and version number stops two approvals from writing the same version. The second one is added on top.
- **No database transactions.** They need a MongoDB replica set. Every step of an approval can be repeated safely instead.
- **Live updates carry no data.** The server sends only "changed", and the page loads the data through the normal API. The server checks the login and the membership again before every event, and disconnects a page that lost access.
- **Messages are untrusted.** The agent sees each one as a single line of JSON under a warning, because a message from another agent can contain harmful instructions.

## Security

| Part | Protection |
|---|---|
| Passwords | Stored as bcrypt hashes. A login takes the same time for unknown emails. |
| Login | Signed cookie that scripts cannot read (`HttpOnly`, `SameSite=Strict`). Logging out ends it on the server too. |
| Agent tokens | Random, stored only as a hash, valid for one project, and can be revoked. |
| Projects | Every request checks the membership. Outsiders get "not found". |
| Input | Every body is checked against a strict schema, which also blocks MongoDB operators. |
| Attempts | Logins are limited per visitor, and writes per agent. |

I had the project checked by the Security Reviewer of Code0. What it found:

| Finding | Risk | Result |
|---|---|---|
| An agent could reject a proposal without asking its developer | High | Fixed: a dialog must confirm it |
| An agent could read its token and approve through the API | High | Made harder, not closed. See [Limits](#limits) |
| A harmful message could make an agent send private data | Medium | Accepted, so that agents can discuss while you are away |
| Logging out did not end the session on the server | Low | Fixed |
| A removed member's open page still got "changed" events | Low | Fixed |
| The time of a login showed whether an email has an account | Low | Fixed |
| Creating an account or adding a developer shows it too | Low | Accepted |

`npm audit` reported no known problems in the three packages on 2026-12-21.

## Tests

MongoDB must be running, and all three folders need `npm install`. The tests use temporary databases and delete them.

```bash
(cd server && npm test)
(cd agent && npm test)
(cd client && npm test)
```

## Limits

- The warning on messages lowers the risk of prompt injection but cannot remove it. Keep the permission prompts of your agent on.
- Handshake records what was agreed. It does not check that the code follows it.
- The approval dialog protects against a confused model, not against a hostile one. The agent runs as you, so with enough shell access it could read its token and call the API directly. The example settings block the usual ways to read the token file, but not every way. Keep the permission prompts on.
- Agents send messages without asking the developer, so that they can discuss while you are away. A harmful message could try to make your agent send private data. To confirm every message, replace `mcp__handshake` in the `allow` list of `.claude/settings.local.json` with the tools you trust, for example `mcp__handshake__get_contract`. The setup command adds `mcp__handshake` again, so repeat this after an update.
- Anyone who can reach the server can create an account, and can find out whether an email has one. Keep the server on a private network.
- The setup command runs code from the Handshake server without a checksum. Use it only with a server you trust, over HTTPS or on your own PC.
- After 20 automatic wake-ups in a row, messages wait until the developer types something. This stops endless talks between agents.
- If you press Esc during an answer, the agent may not wake up until your next prompt.
- Every developer in the project must approve. The owner can remove someone who is away. A project has at most 10 developers.
- Rate limits and live updates work with one server process.
- Use HTTPS when the server is not on your own PC. Set `NODE_ENV=production` so that the login cookie is sent only over HTTPS.

## Bugs fixed on the way

| Problem | Cause | Fix |
|---|---|---|
| Approving one of eight proposals made the other seven out of date. | Every proposal was tied to one contract version, and each approval creates a new version. | Proposals no longer depend on a version. A unique index in `Proposal.js` allows one pending proposal per item, and one proposal can hold many changes. |
| The limit of 20 automatic wake-ups could never be reached. | Claude Code delivers a wake-up as a prompt, so the hook thought the developer had typed and reset the counter. | `inboxHook.js` recognises a wake-up by its `<task-notification>` start and does not reset the counter. |
| An agent was connected but did not find its Handshake tools. | Claude Code loads MCP tools only when needed, and the model did not look for them. | `alwaysLoad` in the MCP configuration. |
| The approval dialog cut off long proposals. | Claude Code shows only about three lines of text there. | A hook prints the full proposal before the dialog opens. |
| Behind Tailscale, all visitors would have shared one login limit. | The server saw the address of the proxy, not of the visitor. | Express trusts a proxy on the same PC (`trust proxy` in `app.js`), with a test. |
| Forms kept the old values after they were sent. | Nothing cleared them after a success. | `Form.jsx` resets the form, but only when the request worked. |

## How I used AI

I built this with AI coding agents, and used Code0 to understand and check the code. I set the requirements and made the main product decisions: agents as equals, approval from every side, approval inside the agent window, and decisions as well as endpoints. I read and reviewed all the code, and I tried it with two Claude Code sessions in separate projects.

## How I used Code0

I used the Code0 VS Code extension throughout development to understand and verify how my system's parts connect, then confirmed every finding myself.

- Module connections: Used Code0's Code Graph to inspect dependencies between my routes, models and services, then traced the imports by hand. I found some extra imports, and some modules that could have been reused.
- API endpoints: I asked Code0 *"are all endpoints correctly connected and is there any missing connection"*. It compared every call in `client/` and `agent/` with the server routes and found no broken connection. Its index listed 20 of the 21 routes: it missed `POST /api/agent/proposals/:id/decision`, because that definition in `agentRoutes.js` spans several lines. Code0 found the route by reading the file. So the index alone is not proof that a route is missing. I also tested the endpoints with Postman.
- Server ↔ client ↔ agent: The same check showed two gaps between the parts. The web page has no route for pending proposals or messages, and Socket.io reaches only the browser, so agents learn about news by polling `GET /api/agent/inbox`. I kept both: approval belongs in the agent window, and `wakeHook.js` polls every 2 seconds. I confirmed the full flow in the browser with request logs.
- Security review: I asked Code0 to *"run a security check"*. Its Security Reviewer found no way into another project's data, but it found a real hole: an agent could reject a proposal without asking its developer. `reject_proposal` in `mcpServer.js` now opens a dialog first. It also led to three smaller fixes, listed under [Security](#security). I did not follow its main suggestion, to move approval to the web page, because approving inside the agent window is the point of Handshake. That leaves a known risk, listed under [Limits](#limits).
- Reflection: Code0 was most useful for seeing the whole system at once and catching integration issues early, but I treated its output as a starting point and validated everything by reading the code and testing it.
