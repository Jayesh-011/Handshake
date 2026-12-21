// Run from agent/: node --test test/config.test.js
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { loadConfig } from '../src/config.js';

let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'handshake-'));
});
after(() => rm(dir, { recursive: true, force: true }));

const save = (text) => writeFile(join(dir, '.handshake.json'), text);

test('returns null when the project does not use Handshake', async () => {
  assert.equal(await loadConfig(dir), null);
});

test('reads url and token, and removes the last slash', async () => {
  await save('{"url": "http://localhost:4000/", "token": "hs_abc"}');
  assert.deepEqual(await loadConfig(dir), { url: 'http://localhost:4000', token: 'hs_abc' });
});

test('refuses bad files without showing the token', async (t) => {
  const bad = [
    ['{"token": "hs_secret", oops', /not valid JSON/],
    ['null', /"url"/],
    ['{"token": "hs_secret"}', /"url"/],
    ['{"url": "file:///etc", "token": "hs_secret"}', /"url"/],
    ['{"url": "http://x"}', /"token"/],
    ['{"url": "http://x", "token": "secret"}', /"token"/],
  ];
  for (const [text, message] of bad) {
    await save(text);
    await assert.rejects(loadConfig(dir), (err) => {
      t.diagnostic(`${text} -> ${err.message}`);
      assert.match(err.message, message);
      assert.doesNotMatch(err.message, /secret/);
      return true;
    });
  }
});
