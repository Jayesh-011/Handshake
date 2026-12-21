import { Contract } from '../models/Contract.js';
import { Message } from '../models/Message.js';
import { Project } from '../models/Project.js';
import { Proposal } from '../models/Proposal.js';
import { User } from '../models/User.js';
import { debug } from '../utils/debug.js';
import { HttpError } from '../utils/HttpError.js';

const DUPLICATE_KEY = 11000;
const MAX_LISTED = 10; // keeps the event text short

// Identifies an endpoint or a decision. Two items with the same key are the same item.
const keyOf = ({ method, path, title }) =>
  title ? `decision: ${title.toLowerCase()}` : `${method} ${path}`;

function describe(changes) {
  const names = changes.slice(0, MAX_LISTED).map((change) => `${change.action} ${keyOf(change)}`);
  const left = changes.length - names.length;
  return names.join(', ') + (left > 0 ? ` and ${left} more` : '');
}

// Tells every agent in the project what happened. readBy skips agents that already know.
const announce = (proposal, text, readBy = []) =>
  Message.create({ project: proposal.project, kind: 'event', proposal: proposal.id, text, readBy });

// Returns the new content of a contract. The old one is not touched.
export function applyChanges(contract, changes) {
  const endpoints = new Map(contract.endpoints.map((item) => [keyOf(item), item]));
  const decisions = new Map(contract.decisions.map((item) => [keyOf(item), item]));

  for (const change of changes) {
    const items = change.kind === 'endpoint' ? endpoints : decisions;
    const { method, path, request, response, title, text } = change;
    if (change.action === 'remove') items.delete(keyOf(change));
    else if (change.kind === 'endpoint') items.set(keyOf(change), { method, path, request, response });
    else items.set(keyOf(change), { title, text });
  }
  return { endpoints: [...endpoints.values()], decisions: [...decisions.values()] };
}

// Creates a proposal. The agent's own developer has already approved it in a dialog,
// so their approval is saved with it.
export async function createProposal(agent, { reason, changes, replaces, dryRun }) {
  debug('createProposal', 'in: agent', agent.id, describe(changes), { replaces, dryRun });
  const { project } = agent;

  const keys = changes.map(keyOf);
  if (new Set(keys).size < keys.length) {
    throw new HttpError(422, 'One proposal can change each endpoint or decision only once');
  }
  const contract = await Contract.current(project);
  const existing = new Set([...contract.endpoints, ...contract.decisions].map(keyOf));
  const missing = changes.find((c) => c.action === 'remove' && !existing.has(keyOf(c)));
  if (missing) throw new HttpError(422, `${keyOf(missing)} is not in the contract`);

  const replaced = { _id: replaces, project, status: 'pending' };
  if (replaces && !(await Proposal.exists(replaced))) {
    throw new HttpError(409, 'The proposal you want to replace is not pending');
  }
  await refuseOverlap(project, keys, replaces);
  if (dryRun) return null;

  if (replaces) await Proposal.updateOne(replaced, { status: 'replaced' });
  let proposal;
  try {
    proposal = await Proposal.create({
      project,
      agent: agent.id,
      reason,
      changes,
      keys,
      decisions: [{ dev: agent.owner, decision: 'approve' }],
    });
  } catch (err) {
    // Another agent proposed the same item a moment ago.
    if (err.code === DUPLICATE_KEY) await refuseOverlap(project, keys);
    throw err;
  }

  const verb = replaces ? `replaced proposal ${replaces} with` : 'proposed';
  await announce(proposal, `${agent.name} ${verb}: ${describe(changes)}. Reason: ${reason}`, [
    agent.id,
  ]);
  debug('createProposal', 'out: proposal', proposal.id);
  return settle(proposal);
}

async function refuseOverlap(project, keys, except) {
  const other = await Proposal.findOne({
    project,
    status: 'pending',
    keys: { $in: keys },
    _id: { $ne: except },
  });
  if (!other) return;
  const shared = other.keys.filter((key) => keys.includes(key)).join(', ');
  throw new HttpError(
    409,
    `Proposal ${other.id} is pending and also changes ${shared}. ` +
      'Review that one, or send yours with "replaces" set to its id',
  );
}

// The pending proposals, each with the names of the developers who did not answer yet.
export async function listPending(agent) {
  const [project, proposals] = await Promise.all([
    Project.findById(agent.project).populate('members', 'name'),
    Proposal.find({ project: agent.project, status: 'pending' })
      .sort({ _id: 1 })
      .populate('agent', 'name role'),
  ]);
  return proposals.map((proposal) => {
    const answered = new Set(proposal.decisions.map(({ dev }) => String(dev)));
    const waiting = project.members.filter(({ id }) => !answered.has(id));
    return {
      ...proposal.toJSON(),
      waitingFor: waiting.map(({ name }) => name),
      answeredByYou: answered.has(String(agent.owner)),
    };
  });
}

// Saves the decision of the agent's owner. The last needed approval publishes a new version.
export async function decideProposal(agent, proposalId, { decision, reason }) {
  debug('decideProposal', 'in:', { proposalId, dev: String(agent.owner), decision });

  const proposal = await Proposal.findOne({ _id: proposalId, project: agent.project });
  if (!proposal) throw new HttpError(404, 'Proposal not found');

  const updated = await saveDecision(proposal, { dev: agent.owner, decision, reason });
  if (decision === 'approve') return settle(updated);

  const { name } = await User.findById(agent.owner);
  await announce(updated, `${name} rejected: ${describe(updated.changes)}. Reason: ${reason}`, [
    agent.id,
  ]);
  return updated;
}

async function saveDecision(proposal, entry) {
  const updated = await Proposal.findOneAndUpdate(
    { _id: proposal.id, status: 'pending', 'decisions.dev': { $ne: entry.dev } },
    {
      $push: { decisions: entry },
      ...(entry.decision === 'reject' && { $set: { status: 'rejected' } }),
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (updated) return updated;

  // Nothing matched: this dev already decided, or the proposal just closed.
  const latest = await Proposal.findById(proposal.id);
  if (latest.status !== 'pending') throw new HttpError(409, `Proposal is ${latest.status}`);
  if (entry.decision === 'approve') return latest;
  throw new HttpError(409, 'You already approved. Send a new proposal that replaces this one');
}

// Publishes the proposal when every member approved it. Otherwise it stays pending.
// There are no transactions, because those need a MongoDB replica set. Every step is safe to
// repeat instead: if the server stops halfway, approving again finishes the work.
async function settle(proposal) {
  // Read the members now, in case someone joined or left a moment ago.
  const { members } = await Project.findById(proposal.project);
  const approvedBy = new Set(proposal.decisions.map(({ dev }) => String(dev)));
  const everyoneApproved = members.every((id) => approvedBy.has(String(id)));
  debug('settle', proposal.id, everyoneApproved ? 'everyone approved' : 'still waiting');
  return everyoneApproved ? publish(proposal) : proposal;
}

// Needed after a member left, because they may have been the last one to answer.
export async function settlePending(projectId) {
  const pending = await Proposal.find({ project: projectId, status: 'pending' });
  for (const proposal of pending) await settle(proposal);
}

async function publish(proposal) {
  let contract = null;
  while (!contract) {
    const current = await Contract.current(proposal.project);
    contract = await Contract.findOne({ proposal: proposal.id });
    if (contract) break; // published before, but the steps below may be missing

    try {
      contract = await Contract.create({
        project: proposal.project,
        version: current.version + 1,
        ...applyChanges(current, proposal.changes),
        proposal: proposal.id,
      });
    } catch (err) {
      // Another request took this version number. Try again on top of it.
      if (err.code !== DUPLICATE_KEY) throw err;
    }
  }

  const { version } = contract;
  await Project.updateOne({ _id: proposal.project }, { $max: { contractVersion: version } });

  // Only one request can change the status, so the event is announced once.
  const approved = await Proposal.findOneAndUpdate(
    { _id: proposal.id, status: { $ne: 'approved' } },
    { status: 'approved' },
    { returnDocument: 'after' },
  );
  if (approved) {
    await announce(
      approved,
      `Everyone approved: ${describe(approved.changes)}. ` +
        `The contract is now version ${version}. You can build it.`,
    );
  }
  debug('publish', 'out: version', version);
  return approved ?? Proposal.findById(proposal.id);
}
