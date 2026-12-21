import mongoose from 'mongoose';
import { endpointSchema } from './endpointSchema.js';

const { ObjectId } = mongoose.Schema.Types;

// What the developers decided about one topic, for example the architecture or the login.
const decisionSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 100 },
    text: { type: String, required: true, maxlength: 4000 },
  },
  { _id: false },
);

// One approved version of the API and the decisions. Versions are added, never edited.
const contractSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true, immutable: true },
    version: { type: Number, required: true, min: 1, immutable: true },
    endpoints: { type: [endpointSchema], immutable: true },
    decisions: { type: [decisionSchema], immutable: true },
    proposal: { type: ObjectId, ref: 'Proposal', required: true, immutable: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    minimize: false,
  },
);

// MongoDB allows each version number once per project.
// This is what stops two proposals from both becoming version 4.
contractSchema.index({ project: 1, version: 1 }, { unique: true });
// A proposal can be published only once.
contractSchema.index({ proposal: 1 }, { unique: true });

// Returns the newest version, or an empty version 0 when nothing is approved yet.
contractSchema.statics.current = async function current(projectId) {
  const newest = await this.findOne({ project: projectId }).sort({ version: -1 });
  return newest ?? { version: 0, endpoints: [], decisions: [] };
};

export const Contract = mongoose.model('Contract', contractSchema);
