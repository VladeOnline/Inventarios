const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const dbPath = require.resolve('../src/db');
const names = ['category', 'supplier', 'location', 'product', 'productStock', 'movement', 'inventoryCount', 'inventoryCountItem', 'inventoryReview', 'invoice', 'invoiceLine'];
const db = { user: { findUnique: async () => ({ id: 1, active: true, role: 'ADMIN' }) } };
for (const name of names) db[name] = { findMany: async () => [], count: async () => 0, createMany: async () => {} };
db.$transaction = async fn => fn(db);
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const authPath = require.resolve('../src/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { verifyToken: () => 1, tokenMatchesPassword: () => true } };
const app = require('../src/app');

test('requiere sesión y permite descargar y revisar el ZIP', async () => {
  assert.equal((await request(app).get('/api/transfer/export')).status, 401);
  const downloaded = await request(app).get('/api/transfer/export').set('Authorization', 'Bearer test').buffer(true).parse((res, done) => { const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => done(null, Buffer.concat(chunks))); });
  assert.equal(downloaded.status, 200);
  assert.match(downloaded.headers['content-type'], /application\/zip/);
  const preview = await request(app).post('/api/transfer/preview').set('Authorization', 'Bearer test').set('Content-Type', 'application/zip').send(downloaded.body);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.destinationEmpty, true);
  assert.equal(preview.body.counts.Product, 0);
  assert.equal((await request(app).post('/api/transfer/import').set('Authorization', 'Bearer test').set('Content-Type', 'application/zip').send(Buffer.from('no es zip'))).status, 400);
});
