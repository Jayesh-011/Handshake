import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const MAX_MESSAGE_LENGTH = 4000;

const messageSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true },
    // "chat" is written by an agent. "event" is written by the server, e.g. "version 4 approved".
    kind: { type: String, enum: ['chat', 'event'], required: true },
    from: {
      type: ObjectId,
      ref: 'Agent',
      default: null,
      required: [
        function isChat() {
          return this.kind === 'chat';
        },
        'A chat message needs a sender',
      ],
    },
    proposal: { type: ObjectId, ref: 'Proposal', default: null },
    text: { type: String, required: true, trim: true, maxlength: MAX_MESSAGE_LENGTH },
    readBy: [{ type: ObjectId, ref: 'Agent' }],
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

messageSchema.index({ project: 1, _id: -1 });

export const Message = mongoose.model('Message', messageSchema);
