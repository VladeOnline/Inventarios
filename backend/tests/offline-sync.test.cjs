const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { Prisma } = require('@prisma/client');
const dbPath = require.resolve('../src/db');
let balance = new Prisma.Decimal(10);
const records = new Map();
const tx = {
  $queryRaw: async () => [{ id: 2, active: true }],
  product: { findUnique: async () => ({ active: true }), updateMany: async () => ({ count: 1 }), findMany: async () => [{ id: 3, name: 'Saco', code: 'S1', unit: 'saco', active: true, stock: balance, minimum: new Prisma.Decimal(1), stocks: [{ productId: 3, locationId: 2, quantity: balance }] }] },
  location: { findMany: async () => [{ id: 2, name: 'Casa', active: true }] },
  category: { findMany: async () => [] },
  supplier: { findMany: async () => [] },
  inventoryCount: { findMany: async () => [] },
  inventoryReview: { findMany: async () => [] },
  invoice: { findMany: async () => [] },
  productStock: {
    upsert: async () => ({}),
    findUnique: async () => ({ quantity: balance }),
    updateMany: async ({ data }) => { balance = data.quantity.increment ? balance.plus(data.quantity.increment) : balance.minus(data.quantity.decrement); return { count: 1 }; },
  },
  movement: { findMany: async () => [...records.values()], create: async ({ data }) => { const record = { ...data, id: records.size + 1, quantity: new Prisma.Decimal(data.quantity), createdAt: data.createdAt || new Date() }; records.set(data.requestId, record); return record; } },
};
const db = { user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) }, movement: { findUnique: async ({ where }) => records.get(where.requestId) || null }, $transaction: async fn => fn(tx) };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');
const send = entry => request(app).post('/api/sync/movements').set('Authorization', 'Bearer test').send({ movements: [entry] });

test('sincronización conserva fecha, evita duplicados y detecta cambios de existencias', async () => {
  const entry = { requestId: 'local-1', productId: 3, locationId: 2, type: 'EXIT', quantity: '2', note: null, expectedQuantity: '10', occurredAt: '2026-03-01T12:30:00.000Z' };
  const applied = await send(entry);
  assert.equal(applied.body.results[0].status, 'applied');
  assert.equal(applied.body.results[0].movement.createdAt, entry.occurredAt);
  assert.equal(balance.toString(), '8');
  const replay = await send(entry);
  assert.equal(replay.body.results[0].status, 'already_applied');
  assert.equal(balance.toString(), '8');
  const conflict = await send({ ...entry, requestId: 'local-2', expectedQuantity: '10' });
  assert.equal(conflict.body.results[0].status, 'rejected');
  assert.match(conflict.body.results[0].message, /existencia cambió/);
  assert.equal(balance.toString(), '8');
});

test('copia local y reconexión preservan los cambios sin envío automático', async () => {
  const { indexedDB } = require('../../frontend/node_modules/fake-indexeddb');
  const { openLocalInventory } = await import('../../frontend/src/local-inventory.js');
  const { createOfflineCoordinator } = await import('../../frontend/src/offline-coordinator.js');
  balance = new Prisma.Decimal(10); records.clear();
  let online = true;
  const local = await openLocalInventory('offline-server-integration', indexedDB);
  const coordinator = createOfflineCoordinator({
    local, ownerId: 'test-account', serverOwnerId: 1, isOnline: () => online,
    getSnapshot: async () => { const response = await request(app).get('/api/offline/snapshot').set('Authorization', 'Bearer test'); assert.equal(response.status, 200); return response.body; },
    send: async payload => { const response = await request(app).post('/api/sync/movements').set('Authorization', 'Bearer test').send(payload); assert.equal(response.status, 200); return response.body; },
  });
  assert.equal((await coordinator.refresh()).phase, 'offline');
  online = false;
  await coordinator.register({ requestId: 'offline-e2e', productId: 3, locationId: 2, type: 'EXIT', quantity: '2' });
  assert.equal((await coordinator.refresh()).local.pending.length, 1);
  assert.equal(balance.toString(), '10');
  online = true;
  const retained = await coordinator.refresh();
  assert.equal(retained.phase, 'offline'); assert.equal(retained.local.pending.length, 1); assert.equal(balance.toString(), '10');
  assert.equal(retained.local.products[0].stock, '8');
  await coordinator.refresh(); assert.equal(records.size, 0);
  local.close();
});
