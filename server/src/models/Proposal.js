import mongoose from 'mongoose';
import { HTTP_METHODS } from './endpointSchema.js';

const { ObjectId, Mixed } = mongoose.Schema.Types;

// One change to the contract: an endpoint, or a decision such as "Use JWT for login".
// validate.js checks which fields each kind needs.
const changeSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['endpoint', 'decision'], required: true },
    // "set" adds or replaces the item. "remove" deletes it.
    action: { type: String, enum: ['set', 'remove'], required: true },
    method: { type: String, enum: HTTP_METHODS },
    path: String,
    request: Mixed,
    response: Mixed,
    title: String,
    text: String,
  },
  { _id: false, minimize: false },
);

// Every connected agent answers for itself, even when one developer owns several.
const decisionSchema = new mongoose.Schema(
  {
    // Missing in decisions saved before agents answered separately.
    agent: { type: ObjectId, ref: 'Agent' },
    dev: { type: ObjectId, ref: 'User', required: true },
    decision: { type: String, enum: ['approve', 'reject'], required: true },
    reason: { type: String, trim: true, maxlength: 1000, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const proposalSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true },
    agent: { type: ObjectId, ref: 'Agent', required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    changes: { type: [changeSchema], required: true },
    // The items this proposal changes, for example "POST /orders".
    keys: { type: [String], default: undefined },
    status: {
      type: String,
      // "stale" is not used any more, but old proposals in the database have it.
      enum: ['pending', 'approved', 'rejected', 'replaced', 'stale'],
      default: 'pending',
    },
    decisions: [decisionSchema],
  },
  { timestamps: true, versionKey: false, minimize: false },
);

proposalSchema.index({ project: 1, _id: -1 });

// Only one pending proposal can change an item. So approving one proposal
// never makes another one out of date.
proposalSchema.index(
  { project: 1, keys: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending', keys: { $exists: true } },
  },
);

export const Proposal = mongoose.model('Proposal', proposalSchema);
