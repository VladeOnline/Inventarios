const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const products = Array.from({ length: 800 }, (_, i) => ({ id: i + 1, name: `Producto ${i + 1}`, unit: 'unidad' }));
const tx = {
  $queryRaw: async () => [{ id: 1 }],
  product: { findMany: async () => products },
  location: { findMany: async () => [{ id: 1, name: 'Casa' }] },
  inventoryCount: { create: async ({ data }) => ({ id: 1, items: data.items.create }) },
};
const dbPath = require.resolve('../src/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) },
  inventoryCount: { findUnique: async () => null },
  $transaction: async fn => fn(tx),
} };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');

test('recibe un conteo completo mayor al antiguo límite de 32 KB', async () => {
  const body = { requestId: 'test-large-count', items: products.map(product => ({ productId: product.id, locationId: 1, quantity: '1.500' })) };
  assert.ok(Buffer.byteLength(JSON.stringify(body)) > 32768);
  const response = await request(app).post('/api/inventory-counts').set('Authorization', 'Bearer test').send(body);
  assert.equal(response.status, 201);
  assert.equal(response.body.items.length, 800);
  assert.equal(response.body.items[799].productName, 'Producto 800');
});

test('conserva el límite de tamaño para las demás rutas y rechaza más de 10000 cantidades', async () => {
  const largeLogin = await request(app).post('/api/auth/login').send({ email: 'a'.repeat(34000), password: 'example' });
  assert.equal(largeLogin.status, 413);
  const items = Array.from({ length: 10001 }, (_, i) => ({ productId: i + 1, locationId: 1, quantity: '0' }));
  const response = await request(app).post('/api/inventory-counts').set('Authorization', 'Bearer test').send({ requestId: 'too-many', items });
  assert.equal(response.status, 400);
});
