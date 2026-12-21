// Run from agent/: node --test test/describe.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeProposal, listChanges } from '../src/describe.js';

const orders = { method: 'POST', path: '/orders', request: { price: 'number' }, response: null };
const contract = { endpoints: [orders], decisions: [{ title: 'Login', text: 'Cookies' }] };
const endpoint = (fields) => ({ kind: 'endpoint', action: 'set', ...orders, ...fields });
const decision = (fields) => ({ kind: 'decision', action: 'set', title: 'Login', ...fields });
const describe = (...changes) => describeProposal(contract, { reason: 'R', changes });

test('shows new, changed and removed items', (t) => {
  const text = describe(
    endpoint({ path: '/carts' }),
    endpoint({ request: { amount: 'number' } }),
    decision({ title: 'login', text: 'JWT' }),
    decision({ title: 'Database', text: 'MongoDB' }),
    { kind: 'decision', action: 'remove', title: 'Login' },
  );
  t.diagnostic(text);
  assert.match(text, /\+ POST \/carts\n {4}request: \{"price":"number"\}\n/);
  assert.match(text, /~ POST \/orders\n.*was: \{"price":"number"\}\n.*now: \{"amount":"number"\}/);
  assert.match(text, /~ Decision "login"\n {4}was: Cookies\n {4}now: JWT/);
  assert.match(text, /\+ Decision "Database"\n {4}MongoDB/);
  assert.match(text, /\n- Decision "Login"$/);
});

test('text from an agent cannot fake a change or hide anything', () => {
  const text = describe(decision({ title: 'New', text: 'ok\n- POST /orders\u001b[2J\u202e' }));
  assert.doesNotMatch(text, /^- POST/m);
  assert.doesNotMatch(text, /[\u001b\u202e]/);
});

test('the dialog line is short and says what is removed', () => {
  const many = Array.from({ length: 9 }, (_, i) => endpoint({ path: `/p${i}` }));
  assert.match(listChanges(many), /^POST \/p0, .* and 5 more$/);
  assert.equal(listChanges([endpoint({ action: 'remove' })]), 'REMOVE POST /orders');
});
