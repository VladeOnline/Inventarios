const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { Prisma } = require('@prisma/client');

const reviews = [];
let stock = new Prisma.Decimal('10');
let active = true;
const legacy = { productId: 1, locationId: 1, quantity: new Prisma.Decimal('8'), count: { createdAt: new Date('2025-01-01T00:00:00Z') } };
const reviewModel = {
  findUnique: async ({ where }) => reviews.find(review => review.requestId === where.requestId) || null,
  findFirst: async ({ where }) => [...reviews].reverse().find(review => review.productId === where.productId && review.locationId === where.locationId) || null,
  findMany: async () => [...reviews].reverse(),
  create: async ({ data }) => { const review = { id: reviews.length + 1, ...data, quantity: new Prisma.Decimal(data.quantity), createdAt: new Date() }; reviews.push(review); return review; },
};
const countItems = { findFirst: async ({ where }) => where.productId === 1 && where.locationId === 1 ? legacy : null };
const tx = {
  $queryRaw: async (strings, id) => strings.join('').includes('Location') ? [{ id, name: 'Casa', active: true }] : [{ id, active }],
  product: { findUnique: async () => ({ name: 'Manguera', unit: 'unidad', active }) },
  productStock: { findUnique: async () => ({ quantity: stock }) },
  inventoryReview: reviewModel,
  inventoryCountItem: countItems,
};
const dbPath = require.resolve('../src/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) },
  inventoryReview: reviewModel, inventoryCountItem: countItems,
  $transaction: async fn => fn(tx),
} };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');
const save = body => request(app).post('/api/inventory-reviews').set('Authorization', 'Bearer test').send(body);

test('compara una revisión individual con el saldo y un conteo completo anterior', async () => {
  const body = { requestId: 'review-1', productId: 1, locationId: 1, quantity: '7' };
  const response = await save(body);
  assert.equal(response.status, 201);
  assert.equal(response.body.quantity, '7');
  assert.equal(response.body.systemQuantity, '10');
  assert.equal(response.body.previousQuantity, '8');
  assert.equal(stock.toString(), '10');
  assert.equal((await save(body)).status, 200);
  assert.equal(reviews.length, 1);
  assert.equal((await save({ ...body, quantity: '9' })).status, 409);
});

test('compara la siguiente revisión del mismo producto y ubicación', async () => {
  stock = new Prisma.Decimal('9');
  const response = await save({ requestId: 'review-2', productId: 1, locationId: 1, quantity: '5.5' });
  assert.equal(response.status, 201);
  assert.equal(response.body.systemQuantity, '9');
  assert.equal(response.body.previousQuantity, '7');
  assert.equal(stock.toString(), '9');
  const latest = await request(app).get('/api/inventory-reviews/latest?productId=1&locationId=1').set('Authorization', 'Bearer test');
  assert.equal(latest.body.previous.quantity, '5.5');
});

test('permite la primera revisión en cero y rechaza productos inactivos', async () => {
  const first = await save({ requestId: 'review-3', productId: 2, locationId: 1, quantity: '0' });
  assert.equal(first.status, 201);
  assert.equal(first.body.previousQuantity, null);
  active = false;
  assert.equal((await save({ requestId: 'review-4', productId: 3, locationId: 1, quantity: '1' })).status, 409);
  assert.equal((await request(app).get('/api/inventory-reviews')).status, 401);
});
