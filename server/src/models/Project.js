import mongoose from 'mongoose';

// A contract change needs a yes from every member and agent, so large teams would block each other.
export const MAX_MEMBERS = 10;

// Set DEBUG=1 to see these logs.
const debug = (fn, ...args) => {
  if (process.env.DEBUG) console.log(`[DEBUG][${fn}]`, ...args);
};

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Starts with only the owner. Use Project.addMember() to add more devs.
    members: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default() {
        return this.owner ? [this.owner] : [];
      },
      validate: [
        {
          validator: (ids) => ids.length <= MAX_MEMBERS,
          message: `A project can have at most ${MAX_MEMBERS} members`,
        },
        {
          validator: (ids) => new Set(ids.map(String)).size === ids.length,
          message: 'A member can be added only once',
        },
      ],
    },
    // Number of the newest approved contract. 0 means nothing is approved yet.
    contractVersion: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'contractVersion must be a whole number' },
    },
  },
  { timestamps: true },
);

projectSchema.index({ members: 1 }); // makes "list my projects" fast

projectSchema.methods.isMember = function isMember(userId) {
  const result = this.members.some((id) => String(id) === String(userId));
  debug('isMember', 'in:', String(userId), 'out:', result);
  return result;
};

// Adds a dev in one database step, so two requests at once cannot pass the limit.
// Returns the updated project, or null if it is full, missing, or already has this dev.
projectSchema.statics.addMember = async function addMember(projectId, userId) {
  debug('addMember', 'in: project', String(projectId), 'user', String(userId));
  const project = await this.findOneAndUpdate(
    {
      _id: projectId,
      members: { $ne: userId },
      [`members.${MAX_MEMBERS - 1}`]: { $exists: false }, // last seat is still empty
    },
    { $push: { members: userId } },
    { returnDocument: 'after' },
  );
  debug('addMember', 'out:', project ? `${project.members.length} members` : 'not added');
  return project;
};

export const Project = mongoose.model('Project', projectSchema);
