// Run from server/: node --test test/models/Project.test.js
// Needs MongoDB. Uses its own temporary database and deletes it at the end.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MAX_MEMBERS, Project } from '../../src/models/Project.js';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27017';
const newId = () => new mongoose.Types.ObjectId();
const devA = newId();
const devB = newId();
const devC = newId();

// runs once before the tests
before(async () => {
  await mongoose.connect(MONGO_URL, {
    dbName: `handshake_test_project_${process.pid}`,
    serverSelectionTimeoutMS: 3000,
  });
});

// runs before each test and removes every project from the collection
beforeEach(() => Project.deleteMany({}));

// runs once after all tests
after(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('a new project has its owner as the only member and version 0', async (t) => {
  const project = await Project.create({ name: '  Shop  ', owner: devA });
  t.diagnostic(`saved: ${JSON.stringify(project)}`);
  assert.equal(project.name, 'Shop');
  assert.deepEqual(project.members.map(String), [String(devA)]);
  assert.equal(project.contractVersion, 0);
});

test('isMember tells members and strangers apart', async () => {
  const project = await Project.create({ name: 'Shop', owner: devA });
  assert.equal(project.isMember(devA), true);
  assert.equal(project.isMember(String(devA)), true);
  assert.equal(project.isMember(devB), false);
});

test('addMember adds the second dev and saves it', async () => {
  const { id } = await Project.create({ name: 'Shop', owner: devA });
  const updated = await Project.addMember(id, devB);
  assert.equal(updated.isMember(devB), true);
  assert.equal((await Project.findById(id)).members.length, 2);
});

// A project with one free seat.
const almostFull = () => {
  const others = Array.from({ length: MAX_MEMBERS - 2 }, newId);
  return Project.create({ name: 'Shop', owner: devA, members: [devA, ...others] });
};

test('addMember returns null for a repeat, a full project, or a missing project', async () => {
  const { id } = await almostFull();
  assert.equal(await Project.addMember(id, devA), null);
  await Project.addMember(id, devB);
  assert.equal(await Project.addMember(id, devC), null);
  assert.equal(await Project.addMember(newId(), devB), null);
  assert.equal((await Project.findById(id)).members.length, MAX_MEMBERS);
});

test('two joins at the same time cannot both take the last seat', async () => {
  const { id } = await almostFull();
  const results = await Promise.all([Project.addMember(id, devB), Project.addMember(id, devC)]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await Project.findById(id)).members.length, MAX_MEMBERS);
});

test('refuses invalid projects', async () => {
  const create = (fields) => Project.create({ name: 'Shop', owner: devA, ...fields });
  await assert.rejects(create({ name: '' }), /name/);
  await assert.rejects(create({ owner: undefined }), /owner/);
  await assert.rejects(create({ members: Array.from({ length: MAX_MEMBERS + 1 }, newId) }), /at most/);
  await assert.rejects(create({ members: [devA, devA] }), /only once/);
  await assert.rejects(create({ contractVersion: -1 }), /contractVersion/);
  await assert.rejects(create({ contractVersion: 1.5 }), /whole number/);
});
