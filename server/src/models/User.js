import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

const SALT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
// bcrypt ignores everything after 72 bytes, so longer passwords are refused.
const MAX_PASSWORD_BYTES = 72;

// Set DEBUG=1 to see these logs. Never log passwords or hashes.
const debug = (fn, ...args) => {
  if (process.env.DEBUG) console.log(`[DEBUG][${fn}]`, ...args);
};

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email is not valid'],
    },
    // Hidden from queries. Ask for it with .select('+passwordHash').
    passwordHash: { type: String, required: true, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, json) => {
        delete json.passwordHash;
        delete json.__v;
        return json;
      },
    },
  },
);

// Turns a plain password into a hash on this user. Call save() afterwards.
userSchema.methods.setPassword = async function setPassword(password) {
  debug('setPassword', 'in: user', this.id);

  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) {
    throw new Error(`Password must not be longer than ${MAX_PASSWORD_BYTES} bytes`);
  }

  this.passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  debug('setPassword', 'out: hash set');
};

// Returns true when the password is correct. Needs passwordHash to be loaded.
userSchema.methods.verifyPassword = async function verifyPassword(password) {
  debug('verifyPassword', 'in: user', this.id);

  if (!this.passwordHash) {
    throw new Error("passwordHash is not loaded, use .select('+passwordHash')");
  }

  const matches =
    typeof password === 'string' && (await bcrypt.compare(password, this.passwordHash));
  debug('verifyPassword', 'out:', matches);
  return matches;
};

export const User = mongoose.model('User', userSchema);
