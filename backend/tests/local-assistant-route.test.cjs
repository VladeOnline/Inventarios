const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

let movementFilter;
const dbPath = require.resolve('../src/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN', passwordHash: 'test' }) },
  movement: { findMany: async ({ where }) => { movementFilter = where; return []; } },
} };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');

test('la ruta aplica el filtro de octubre y no lo sustituye por movimientos recientes', async () => {
  const res = await request(app).post('/api/assistant/query').set('Authorization', 'Bearer test').send({ query: 'movimientos de octubre de 2026' });
  assert.equal(res.status, 200);
  assert.equal(movementFilter.createdAt.gte.toISOString(), '2026-10-01T06:00:00.000Z');
  assert.equal(movementFilter.createdAt.lt.toISOString(), '2026-11-01T06:00:00.000Z');
  assert.match(res.body.message, /01\/10\/2026 al 31\/10\/2026/);
  assert.deepEqual(res.body.movements, []);
});
