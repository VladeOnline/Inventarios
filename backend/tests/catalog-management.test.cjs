const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

let supplier = { id: 1, name: 'Proveedor', contact: 'Ana', active: true };
let location = { id: 1, name: 'Casa', active: true };
let stockCount = 0;
const supplierModel = {
  findUnique: async () => supplier,
  update: async ({ data }) => { supplier = { ...supplier, ...data }; return supplier; },
};
const locationModel = {
  findUnique: async () => location,
  update: async ({ data }) => { location = { ...location, ...data }; return location; },
};
const dbPath = require.resolve('../src/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) },
  supplier: supplierModel,
  location: locationModel,
  $transaction: async fn => fn({
    $queryRaw: async () => [{ id: location.id }],
    productStock: { count: async () => stockCount },
    location: locationModel,
  }),
} };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');
const change = (path, body) => request(app).patch(`/api/${path}/1`).set('Authorization', 'Bearer test').send(body);

test('permite editar, desactivar y reactivar un proveedor', async () => {
  let res = await change('suppliers', { name: 'Proveedor nuevo', phone: '1234' });
  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Proveedor nuevo');
  assert.equal(res.body.contact, 'Ana');
  res = await change('suppliers', { active: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.active, false);
  res = await change('suppliers', { active: true });
  assert.equal(res.status, 200);
  assert.equal(res.body.active, true);
});

test('permite cambiar el nombre de una ubicación', async () => {
  const res = await change('locations', { name: 'Casa principal' });
  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Casa principal');
});

test('impide desactivar una ubicación con existencias y permite hacerlo cuando está vacía', async () => {
  stockCount = 1;
  let res = await change('locations', { active: false });
  assert.equal(res.status, 409);
  assert.equal(location.active, true);
  stockCount = 0;
  res = await change('locations', { active: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.active, false);
  res = await change('locations', { active: true });
  assert.equal(res.status, 200);
  assert.equal(res.body.active, true);
});
