// Runs client-setup.sh against a small HTTPS server, with a temporary home folder.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../client-setup.sh', import.meta.url));
const LINE = 'export NODE_EXTRA_CA_CERTS="$HOME/.handshake/handshake-root.crt"';

let dir;
let server;
let url;
let pem;
let fingerprint;
let home;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'handshake-setup-'));
  const [key, crt] = [join(dir, 'key.pem'), join(dir, 'crt.pem')];
  execFileSync('openssl', [
    ...'req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=test'.split(' '),
    ...['-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', crt],
  ], { stdio: 'ignore' });
  pem = readFileSync(crt, 'utf8');
  fingerprint = new X509Certificate(pem).fingerprint256;

  server = createServer({ key: readFileSync(key), cert: pem }, (req, res) => {
    if (req.url === '/handshake-root.crt') return res.end(pem);
    if (req.url === '/api/health') return res.end('{"ok":true}');
    return res.writeHead(404).end();
  }).listen(0, 'localhost');
  await once(server, 'listening');
  url = `https://localhost:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  home = mkdtempSync(join(dir, 'home-'));
});

function run(args, env = {}) {
  const { NODE_EXTRA_CA_CERTS: _unused, ...rest } = process.env;
  return new Promise((resolve) => {
    execFile('bash', [SCRIPT, ...args], {
      env: { ...rest, HOME: home, SHELL: '/bin/bash', ...env },
    }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, out: stdout + stderr }));
  });
}

const read = (file) => readFileSync(join(home, file), 'utf8');

test('saves the certificate and changes the shell file only once', async () => {
  writeFileSync(join(home, '.bashrc'), 'alias a=b');
  for (let i = 0; i < 2; i += 1) {
    const { code, out } = await run([url, fingerprint]);
    assert.equal(code, 0, out);
  }
  assert.equal(new X509Certificate(read('.handshake/handshake-root.crt')).fingerprint256, fingerprint);
  assert.ok(read('.bashrc').startsWith('alias a=b\n'));
  assert.equal(read('.bashrc').split(LINE).length, 2);
});

test('uses .zshrc for zsh, and accepts a fingerprint without colons', async () => {
  const { code } = await run([url, fingerprint.replaceAll(':', '').toLowerCase()], { SHELL: '/bin/zsh' });
  assert.equal(code, 0);
  assert.ok(read('.zshrc').includes(LINE));
});

test('changes nothing when the fingerprint is wrong', async () => {
  const { code, out } = await run([url, 'AB'.repeat(32)]);
  assert.equal(code, 1);
  assert.match(out, /another fingerprint/);
  assert.ok(!existsSync(join(home, '.handshake')));
  assert.ok(!existsSync(join(home, '.bashrc')));
});

test('keeps an existing NODE_EXTRA_CA_CERTS', async () => {
  writeFileSync(join(home, '.bashrc'), 'export NODE_EXTRA_CA_CERTS=/other.crt\n');
  const { code, out } = await run([url, fingerprint]);
  assert.equal(code, 0);
  assert.match(out, /already points to another file/);
  assert.equal(read('.bashrc'), 'export NODE_EXTRA_CA_CERTS=/other.crt\n');
});

test('refuses http, a missing fingerprint and a server that does not answer', async () => {
  for (const args of [['http://localhost', fingerprint], [url], [url, 'abc'], ['https://localhost:1', fingerprint]]) {
    assert.equal((await run(args)).code, 1, args.join(' '));
  }
  assert.ok(!existsSync(join(home, '.handshake')));
});

const hasCertutil = (() => {
  try {
    execFileSync('sh', ['-c', 'command -v certutil'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('adds the certificate to a Firefox profile', { skip: !hasCertutil && 'certutil is missing' }, async () => {
  const profile = join(home, '.mozilla/firefox/abc.default');
  mkdirSync(profile, { recursive: true });
  execFileSync('certutil', ['-N', '-d', `sql:${profile}`, '--empty-password']);
  for (let i = 0; i < 2; i += 1) assert.match((await run([url, fingerprint])).out, /stores updated: 1\. /);
  const list = execFileSync('certutil', ['-L', '-d', `sql:${profile}`], { encoding: 'utf8' });
  assert.equal(list.match(/^Handshake +C,,/gm)?.length, 1, list);
});
