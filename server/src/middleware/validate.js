import { z } from 'zod';
import { HTTP_METHODS } from '../models/endpointSchema.js';
import { MAX_MESSAGE_LENGTH } from '../models/Message.js';

// Checks req.body and replaces it with the cleaned version. Bad input becomes a 400 response.
export const validate = (schema) => (req, _res, next) => {
  req.body = schema.parse(req.body ?? {});
  next();
};

const text = (max) => z.string().trim().min(1).max(max);
export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Not a valid id');

const password = z
  .string()
  .min(8)
  .refine((value) => Buffer.byteLength(value) <= 72, 'Must not be longer than 72 bytes');
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

// Keys like "$set", "a.b" and "__proto__" have special meaning in MongoDB or JavaScript.
function hasOnlySafeKeys(value) {
  if (value === null || typeof value !== 'object') return true;
  return Object.entries(value).every(
    ([key, child]) =>
      !key.startsWith('$') && !key.includes('.') && key !== '__proto__' && hasOnlySafeKeys(child),
  );
}

// z.any() leaves the value untouched, so the key check sees exactly what was sent.
const jsonShape = z
  .any()
  .refine(
    (value) => value === null || typeof value === 'object',
    'Must be a JSON object, an array or null',
  )
  .refine(hasOnlySafeKeys, 'Keys must not start with "$", contain "." or be "__proto__"')
  .default(null);

const endpoint = {
  method: z.enum(HTTP_METHODS),
  path: z.string().max(200).regex(/^\/[^\s?#]*$/, 'Must start with "/" and have no spaces, ? or #'),
};

const set = z.literal('set');
const remove = z.literal('remove');
const endpointChange = z.discriminatedUnion('action', [
  z.strictObject({
    kind: z.literal('endpoint'),
    action: set,
    ...endpoint,
    request: jsonShape,
    response: jsonShape,
  }),
  z.strictObject({ kind: z.literal('endpoint'), action: remove, ...endpoint }),
]);
const decisionChange = z.discriminatedUnion('action', [
  z.strictObject({ kind: z.literal('decision'), action: set, title: text(100), text: text(4000) }),
  z.strictObject({ kind: z.literal('decision'), action: remove, title: text(100) }),
]);
const change = z.discriminatedUnion('kind', [endpointChange, decisionChange]);

export const schemas = {
  register: z.strictObject({ name: text(80), email, password }),
  login: z.strictObject({ email, password: z.string().max(1000) }),
  createProject: z.strictObject({ name: text(80) }),
  addMember: z.strictObject({ email }),
  createAgent: z.strictObject({ name: text(40), role: text(40) }),
  sendMessage: z.strictObject({
    text: text(MAX_MESSAGE_LENGTH),
    proposalId: objectId.optional(),
  }),
  markRead: z.strictObject({ messageIds: z.array(objectId).min(1).max(100) }),
  createProposal: z.strictObject({
    reason: text(1000),
    changes: z.array(change).min(1).max(30),
    replaces: objectId.optional(), // a pending proposal that this one takes over
    dryRun: z.boolean().default(false), // only check it, do not save it
  }),
  decide: z.discriminatedUnion('decision', [
    z.strictObject({
      decision: z.literal('approve'),
      reason: z.string().trim().max(1000).default(''),
    }),
    // The agent has to learn why, so a rejection needs a reason.
    z.strictObject({ decision: z.literal('reject'), reason: text(1000) }),
  ]),
};
