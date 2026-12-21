// Run from server/: node --test test/installer.test.js
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { installerPath } from '../src/utils/installer.js';

let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'handshake-'));
  await mkdir(join(dir, 'dist'));
});
after(() => rm(dir, { recursive: true, force: true }));

const setVersion = (version) =>
  writeFile(join(dir, 'package.json'), JSON.stringify({ version }));

test('offers only a package of the current version', async (t) => {
  await setVersion('1.0.0');
  assert.equal(installerPath(dir), null);

  await writeFile(join(dir, 'dist', 'handshake-agent-1.0.0.tgz'), '');
  t.diagnostic(installerPath(dir));
  assert.equal(installerPath(dir), '/api/downloads/handshake-agent-1.0.0.tgz');

  await setVersion('1.1.0');
  assert.equal(installerPath(dir), null, 'an old package is not offered');
});
