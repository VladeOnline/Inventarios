const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const dbPath = require.resolve('../src/db');
const tx = { location: { findMany: async () => [{ id: 1, name: 'Casa', active: true }] }, product: { findMany: async () => [] } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) }, $transaction: async fn => fn(tx) } };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');
const route = query => request(app).get(`/api/reports/inventory.pdf${query}`).set('Authorization', 'Bearer test');

test('el PDF requiere sesión y valida los filtros', async () => {
  assert.equal((await request(app).get('/api/reports/inventory.pdf')).status, 401);
  assert.equal((await route('?locationId=no')).status, 400);
  assert.equal((await route('?lowStock=todo')).status, 400);
  assert.equal((await route('?locationId=99')).status, 404);
  const result = await route('?locationId=1&lowStock=true');
  assert.equal(result.status, 200);
  assert.match(result.headers['content-type'], /application\/pdf/);
  assert.equal(result.body.subarray(0, 5).toString(), '%PDF-');
});
