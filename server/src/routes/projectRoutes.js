import { Router } from 'express';
import { requireDev, requireMember } from '../middleware/auth.js';
import { notifyChange } from '../middleware/notifyChange.js';
import { objectId, schemas, validate } from '../middleware/validate.js';
import { Agent } from '../models/Agent.js';
import { Contract } from '../models/Contract.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { settlePending } from '../services/proposals.js';
import { HttpError } from '../utils/HttpError.js';
import { installerPath } from '../utils/installer.js';

const PAGE_SIZE = 100; // lists return the newest 100 items

// Everything a dev can do: /api/projects
export function projectRoutes(options) {
  const router = Router();
  router.use(requireDev(options));
  router.use('/:projectId', requireMember, notifyChange(options));

  router.post('/', validate(schemas.createProject), async (req, res) => {
    const project = await Project.create({ name: req.body.name, owner: req.user.id });
    res.status(201).json({ project });
  });

  router.get('/', async (req, res) => {
    res.json({ projects: await Project.find({ members: req.user.id }).sort({ _id: -1 }) });
  });

  router.get('/:projectId', async (req, res) => {
    const [project, agents, contract] = await Promise.all([
      req.project.populate('members', 'name email'),
      Agent.find({ project: req.project.id, revokedAt: null }),
      Contract.current(req.project.id),
    ]);
    res.json({ project, agents, contract });
  });

  router.post('/:projectId/members', validate(schemas.addMember), async (req, res) => {
    if (String(req.project.owner) !== req.user.id) {
      throw new HttpError(403, 'Only the project owner can add a member');
    }
    const user = await User.findOne({ email: req.body.email });
    if (!user) throw new HttpError(404, 'No user with this email, ask them to register first');

    const project = await Project.addMember(req.project.id, user.id);
    if (!project) throw new HttpError(409, 'Project is full or this dev is already a member');
    res.status(201).json({ project });
  });

  // Also revokes the agents of this dev. Their missing approval blocks nothing any more.
  router.delete('/:projectId/members/:userId', async (req, res) => {
    const userId = objectId.parse(req.params.userId);
    if (String(req.project.owner) !== req.user.id) {
      throw new HttpError(403, 'Only the project owner can remove a member');
    }
    if (userId === req.user.id) throw new HttpError(409, 'The owner cannot leave the project');
    if (!req.project.isMember(userId)) throw new HttpError(404, 'This dev is not a member');

    const project = req.project.id;
    await Agent.updateMany({ project, owner: userId, revokedAt: null }, { revokedAt: new Date() });
    await Project.updateOne({ _id: project }, { $pull: { members: userId } });
    await settlePending(project);
    res.status(204).end();
  });

  // The token is in this response only. It cannot be read again later.
  router.post('/:projectId/agents', validate(schemas.createAgent), async (req, res) => {
    const { agent, token } = await Agent.register({
      project: req.project.id,
      owner: req.user.id,
      ...req.body,
    });
    res.status(201).json({ agent, token, installer: installerPath() });
  });

  router.delete('/:projectId/agents/:agentId', async (req, res) => {
    const agent = await Agent.findOneAndUpdate(
      {
        _id: objectId.parse(req.params.agentId),
        project: req.project.id,
        owner: req.user.id, // devs can revoke only their own agents
        revokedAt: null,
      },
      { revokedAt: new Date() },
    );
    if (!agent) throw new HttpError(404, 'You have no active agent with this id');
    await settlePending(req.project.id); // nobody waits for this agent any more
    res.status(204).end();
  });

  router.get('/:projectId/contracts', async (req, res) => {
    const contracts = await Contract.find({ project: req.project.id })
      .sort({ version: -1 })
      .limit(PAGE_SIZE);
    res.json({ contracts });
  });

  return router;
}
