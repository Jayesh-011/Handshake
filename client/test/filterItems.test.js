// Run from client/: node --test test/filterItems.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterItems } from '../src/filterItems.js';

const endpoints = [
  { method: 'GET', path: '/orders' },
  { method: 'POST', path: '/orders' },
  { method: 'GET', path: '/users/:id' },
];
const paths = (search) => filterItems(endpoints, search).map((e) => `${e.method} ${e.path}`);

test('finds by method, path or both, in any case', () => {
  assert.deepEqual(paths('orders'), ['GET /orders', 'POST /orders']);
  assert.deepEqual(paths('  get ORDERS '), ['GET /orders']);
  assert.deepEqual(paths('nothing'), []);
});

test('an empty search keeps everything', () => {
  assert.equal(paths('').length, 3);
  assert.equal(paths('   ').length, 3);
});

test('finds decisions by title and text', () => {
  const decisions = [{ title: 'Login', text: 'JWT in a cookie' }];
  assert.equal(filterItems(decisions, 'jwt login').length, 1);
  assert.equal(filterItems(decisions, 'session').length, 0);
});
