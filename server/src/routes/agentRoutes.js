import { Router } from 'express';
import { requireAgent } from '../middleware/auth.js';
import { notifyChange } from '../middleware/notifyChange.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { objectId, schemas, validate } from '../middleware/validate.js';
import { Contract } from '../models/Contract.js';
import { Message } from '../models/Message.js';
import { Proposal } from '../models/Proposal.js';
import { createProposal, decideProposal, listPending } from '../services/proposals.js';
import { HttpError } from '../utils/HttpError.js';

const INBOX_SIZE = 20;

// Everything an agent can do: /api/agent. An agent speaks for its owner: the MCP server sends
// a decision only after the developer answered a dialog.
export function agentRoutes({ limits, onProjectChange }) {
  const router = Router();
  router.use(requireAgent);

  // Stops two agents from answering each other without end.
  const limitWrites = rateLimit({ max: limits.agentWrites, keyOf: (req) => req.agent.id });
  const notify = notifyChange({ onProjectChange });

  router.get('/me', (req, res) => res.json({ agent: req.agent }));

  router.get('/contract', async (req, res) => {
    res.json({ contract: await Contract.current(req.agent.project) });
  });

  router.post('/messages', limitWrites, notify, validate(schemas.sendMessage), async (req, res) => {
    const { text, proposalId } = req.body;
    const { id, project } = req.agent;
    if (proposalId && !(await Proposal.exists({ _id: proposalId, project }))) {
      throw new HttpError(404, 'Proposal not found');
    }
    const message = await Message.create({
      project,
      kind: 'chat',
      from: id,
      proposal: proposalId,
      text,
      readBy: [id],
    });
    res.status(201).json({ message });
  });

  // Oldest unread first. Messages stay unread until the agent confirms them with /inbox/read,
  // so nothing is lost if the agent stops before it sees them.
  router.get('/inbox', async (req, res) => {
    const { id, project, createdAt } = req.agent;
    const pending = await Proposal.distinct('_id', { project, status: 'pending' });
    const messages = await Message.find({
      project,
      readBy: { $ne: id },
      // A new agent does not get the old history, only the proposals that wait for its answer.
      $or: [{ createdAt: { $gte: createdAt } }, { kind: 'event', proposal: { $in: pending } }],
    })
      .sort({ _id: 1 })
      .limit(INBOX_SIZE)
      .select('-readBy')
      .populate('from', 'name role');
    res.json({ messages });
  });

  router.post('/inbox/read', validate(schemas.markRead), async (req, res) => {
    await Message.updateMany(
      { _id: { $in: req.body.messageIds }, project: req.agent.project },
      { $addToSet: { readBy: req.agent.id } },
    );
    res.status(204).end();
  });

  router.post('/proposals', limitWrites, notify, validate(schemas.createProposal), async (req, res) => {
    res.status(201).json({ proposal: await createProposal(req.agent, req.body) });
  });

  router.get('/proposals', async (req, res) => {
    res.json({ proposals: await listPending(req.agent) });
  });

  router.post(
    '/proposals/:proposalId/decision',
    limitWrites,
    notify,
    validate(schemas.decide),
    async (req, res) => {
      const proposalId = objectId.parse(req.params.proposalId);
      res.json({ proposal: await decideProposal(req.agent, proposalId, req.body) });
    },
  );

  return router;
}
