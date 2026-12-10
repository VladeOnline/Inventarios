const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { Prisma } = require('@prisma/client');

let product = { id: 1, active: true, stock: new Prisma.Decimal(0), minimum: new Prisma.Decimal(0) };
const products = {
  findUnique: async () => product,
  updateMany: async ({ where, data }) => {
    if (where.stock === 0 && !product.stock.isZero()) return { count: 0 };
    product = { ...product, ...data }; return { count: 1 };
  },
  update: async ({ data }) => { product = { ...product, ...data }; return product; },
};
const dbPath = require.resolve('../src/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) },
  product: products,
  $transaction: async fn => fn({ product: products }),
} };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');
const change = body => request(app).patch('/api/products/1').set('Authorization', 'Bearer test').send(body);

test('impide desactivar un producto que todavía tiene existencias', async () => {
  product = { id: 1, active: true, stock: new Prisma.Decimal(2), minimum: new Prisma.Decimal(0) };
  const res = await change({ active: false });
  assert.equal(res.status, 409);
  assert.equal(product.active, true);
  assert.match(res.body.message, /tiene existencias/);
});

test('permite desactivar y volver a activar un producto sin existencias', async () => {
  product = { id: 1, active: true, stock: new Prisma.Decimal(0), minimum: new Prisma.Decimal(0) };
  assert.equal((await change({ active: false })).body.active, false);
  assert.equal((await change({ active: true })).body.active, true);
});
