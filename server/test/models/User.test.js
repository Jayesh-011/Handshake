// Run from server/: node --test test/models/User.test.js
// Needs MongoDB. Uses its own temporary database and deletes it at the end.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { User } from '../../src/models/User.js';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27017';
const PASSWORD = 'correct-horse';

async function createUser(overrides = {}) {
  const user = new User({ name: 'Dev A', email: 'dev.a@example.com', ...overrides });
  await user.setPassword(PASSWORD);
  return user.save();
}

// runs once before the test
before(async () => {
  await mongoose.connect(MONGO_URL, {
    dbName: `handshake_test_user_${process.pid}`,
    serverSelectionTimeoutMS: 3000,
  });
  await User.init(); // wait for the unique email index
});

// runs before each test in this file and it remove every user from the collection
beforeEach(() => User.deleteMany({}));

// run's after all the test ends
after(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('saves a user with a clean email and a hashed password', async (t) => {
  const user = await createUser({ email: '  Dev.A@Example.COM ' });
  t.diagnostic(`saved email: ${user.email}`);
  assert.equal(user.email, 'dev.a@example.com');
  assert.notEqual(user.passwordHash, PASSWORD);
});

test('accepts the right password and refuses wrong ones', async () => {
  const { id } = await createUser();
  const user = await User.findById(id).select('+passwordHash');
  assert.equal(await user.verifyPassword(PASSWORD), true);
  assert.equal(await user.verifyPassword('wrong-password'), false);
  assert.equal(await user.verifyPassword(undefined), false);
});

test('never exposes the hash in queries or JSON', async () => {
  const created = await createUser();
  const found = await User.findById(created.id);
  assert.equal(found.passwordHash, undefined);
  assert.ok(!('passwordHash' in found.toJSON()));
  assert.ok(!('passwordHash' in created.toJSON()));
  await assert.rejects(found.verifyPassword(PASSWORD), /not loaded/);
});

test('refuses a duplicate email, even in different case', async () => {
  await createUser();
  await assert.rejects(createUser({ email: 'DEV.A@example.com' }), { code: 11000 });
});

test('refuses missing or invalid fields', async () => {
  await assert.rejects(createUser({ name: '' }), /name/);
  await assert.rejects(createUser({ email: 'not-an-email' }), /Email is not valid/);
  await assert.rejects(new User({ name: 'X', email: 'x@example.com' }).save(), /passwordHash/);
});

test('enforces password length limits', async () => {
  const user = new User({ name: 'Dev A', email: 'dev.a@example.com' });
  await assert.rejects(user.setPassword('1234567'), /at least 8/);
  await assert.rejects(user.setPassword(undefined), /at least 8/);
  await assert.rejects(user.setPassword('a'.repeat(73)), /72 bytes/);
  await assert.rejects(user.setPassword('é'.repeat(37)), /72 bytes/); // 74 bytes
  await user.setPassword('a'.repeat(72));
});

test('a login for an unknown email takes as long as a wrong password', async (t) => {
  const user = new User({ name: 'T', email: 't@example.com' });
  await user.setPassword('correct-horse');
  await User.verifyNobody('warm up');
  const time = async (check) => {
    const start = performance.now();
    assert.equal(await check(), false);
    return performance.now() - start;
  };
  const wrong = await time(() => user.verifyPassword('wrong-password'));
  const unknown = await time(() => User.verifyNobody('wrong-password'));
  t.diagnostic(`wrong password ${wrong.toFixed()} ms, unknown email ${unknown.toFixed()} ms`);
  assert.ok(unknown > wrong / 3, 'the password check is not skipped');
});
