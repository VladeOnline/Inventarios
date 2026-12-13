const { test } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const { exportZip, readZip, importData } = require('../src/transfer');

const names = ['category', 'supplier', 'location', 'product', 'productStock', 'movement', 'inventoryCount', 'inventoryCountItem', 'inventoryReview', 'invoice', 'invoiceLine'];
const createdAt = new Date('2026-01-01T00:00:00.000Z');
function database(initial = {}) {
  const state = Object.fromEntries(names.map(name => [name, initial[name] || []]));
  const db = {};
  for (const name of names) db[name] = { findMany: async () => state[name], count: async () => state[name].length, createMany: async ({ data }) => { state[name].push(...data); } };
  db.$transaction = async fn => fn(db);
  return { db, state };
}
const sample = {
  category: [{ id: 1, name: 'Alimentos' }],
  location: [{ id: 2, name: 'Casa', active: true, createdAt }],
  product: [{ id: 3, code: 'A', name: 'Alimento', unit: 'bolsa', cost: '2.00', price: '4.00', minimum: '1', stock: '3', active: true, categoryId: 1, supplierId: null, createdAt, updatedAt: createdAt }],
  productStock: [{ productId: 3, locationId: 2, quantity: '3' }],
  movement: [{ id: 4, requestId: 'entrada-1', type: 'ENTRY', quantity: '3', note: null, productId: 3, locationId: 2, userId: 77, createdAt }],
};

test('ZIP exporta e importa datos conservando existencias y usando la cuenta de destino', async () => {
  const archive = await exportZip(database(sample).db);
  const parsed = await readZip(archive);
  assert.equal(parsed.counts.Product, 1);
  assert.equal(parsed.counts.Movement, 1);
  assert.equal(Object.hasOwn(parsed.records.Movement[0], 'userId'), false);
  const target = database();
  await importData(target.db, parsed.records, 9);
  assert.equal(target.state.product[0].stock, '3');
  assert.equal(target.state.movement[0].userId, 9);
});

test('rechaza una base con datos sin modificarla', async () => {
  const parsed = await readZip(await exportZip(database(sample).db));
  const target = database({ category: [{ id: 1, name: 'Existente' }] });
  await assert.rejects(importData(target.db, parsed.records, 9), /ya tiene datos/);
  assert.equal(target.state.category[0].name, 'Existente');
  assert.equal(target.state.product.length, 0);
});

test('rechaza archivos ajenos y existencias inconsistentes', async () => {
  await assert.rejects(readZip(Buffer.from('no es zip')), /ZIP/);
  const broken = { ...sample, productStock: [{ productId: 3, locationId: 2, quantity: '2' }] };
  await assert.rejects(readZip(await exportZip(database(broken).db)), /no coinciden/);
  const zip = new JSZip(); zip.file('../datos.json', '{}');
  await assert.rejects(readZip(await zip.generateAsync({ type: 'nodebuffer' })), /formato/);
});
