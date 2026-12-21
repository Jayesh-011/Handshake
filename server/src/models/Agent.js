import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { debug } from '../utils/debug.js';

const { ObjectId } = mongoose.Schema.Types;

// Tokens are long and random, so a fast hash is enough. Passwords need bcrypt.
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const agentSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true },
    owner: { type: ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    role: { type: String, required: true, trim: true, maxlength: 40 }, // e.g. "frontend"
    tokenHash: { type: String, required: true, unique: true, select: false },
    revokedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, json) => {
        delete json.tokenHash;
        delete json.__v;
        return json;
      },
    },
  },
);

// Active agents in one project need different names. A revoked name can be used again.
agentSchema.index(
  { project: 1, name: 1 },
  { unique: true, partialFilterExpression: { revokedAt: null } },
);

// Creates an agent and returns its token. Only the hash is stored, so the token is shown once.
agentSchema.statics.register = async function register({ project, owner, name, role }) {
  debug('Agent.register', 'in:', { project: String(project), owner: String(owner), name, role });
  const token = `hs_${randomBytes(32).toString('base64url')}`;
  const agent = await this.create({ project, owner, name, role, tokenHash: hashToken(token) });
  debug('Agent.register', 'out: agent', agent.id);
  return { agent, token };
};

// Returns the active agent that owns this token, or null.
agentSchema.statics.findByToken = async function findByToken(token) {
  const agent = await this.findOne({ tokenHash: hashToken(token), revokedAt: null });
  debug('Agent.findByToken', 'out:', agent ? agent.id : 'no match');
  return agent;
};

export const Agent = mongoose.model('Agent', agentSchema);
