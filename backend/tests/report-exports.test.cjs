const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { Prisma } = require('@prisma/client');
const { createInventoryWorkbook } = require('../src/reports/inventory-workbook');
const { createInventoryPdf } = require('../src/reports/inventory-pdf');

const decimal = value => new Prisma.Decimal(value);
const locations = [{ id: 1, name: 'Casa', active: true }, { id: 2, name: 'Orotina', active: true }, { id: 3, name: 'Cooparroz', active: true }, { id: 4, name: 'Bodega nueva', active: true }];
const products = [
  { id: 1, code: 'ABC', name: 'Fertilizante de prueba', unit: 'Saco de 25 kg', active: true, stock: decimal(5), minimum: decimal(5), cost: decimal(100), price: decimal(150), category: { name: 'Abono' }, supplier: null, stocks: [{ locationId: 1, quantity: decimal(2) }, { locationId: 2, quantity: decimal(3) }] },
  { id: 2, code: 'XYZ', name: 'Semilla de prueba', unit: 'Bolsa', active: true, stock: decimal(10), minimum: decimal(1), cost: decimal(200), price: decimal(250), category: { name: 'Semilla' }, supplier: null, stocks: [{ locationId: 2, quantity: decimal(10) }] },
];
const countItem = (locationId, quantity) => ({ productId: 1, locationId, productName: products[0].name, productUnit: products[0].unit, locationName: locations[locationId - 1].name, quantity: decimal(quantity) });
const counts = [
  { id: 2, createdAt: new Date('2026-12-09T18:00:00Z'), items: [countItem(1, 2), countItem(2, 3)] },
  { id: 1, createdAt: new Date('2026-12-01T18:00:00Z'), items: [countItem(1, 4), countItem(2, 4)] },
];
const tx = {
  location: { findMany: async () => locations },
  product: { findMany: async () => products },
  movement: { findMany: async () => [] },
  supplier: { findMany: async () => [] },
  category: { findMany: async () => [{ name: 'Abono' }] },
  inventoryCount: { findMany: async () => counts },
  inventoryReview: { findMany: async () => [{ createdAt: new Date('2026-12-10T18:00:00Z'), productName: products[0].name, productUnit: products[0].unit, locationName: 'Casa', quantity: decimal(2), systemQuantity: decimal(3), previousQuantity: decimal(5), previousAt: new Date('2026-12-01T18:00:00Z') }] },
};
const db = { $transaction: async fn => fn(tx) };

test('el Excel conserva ubicaciones dinámicas, cantidades y comparación de conteos', async () => {
  const workbook = new ExcelJS.Workbook();
  const buffer = await createInventoryWorkbook(db);
  await workbook.xlsx.load(buffer);
  if (process.env.REPORT_PREVIEW_DIR) { fs.mkdirSync(process.env.REPORT_PREVIEW_DIR, { recursive: true }); fs.writeFileSync(path.join(process.env.REPORT_PREVIEW_DIR, 'inventario.xlsx'), Buffer.from(buffer)); }
  const sheet = workbook.getWorksheet('Inventario');
  const headers = sheet.getRow(4).values;
  const row = sheet.getRow(5);
  assert.equal(sheet.views[0].ySplit, 4);
  assert.equal(row.getCell(headers.indexOf('Casa')).value, 2);
  assert.equal(row.getCell(headers.indexOf('Orotina')).value, 3);
  assert.equal(row.getCell(headers.indexOf('Bodega nueva')).value, 0);
  assert.equal(row.getCell(headers.indexOf('Total')).value, 5);
  assert.equal(row.getCell(headers.indexOf('Diferencia (ver Comparacion)')).value, null);
  const compared = workbook.getWorksheet('Comparacion').getRow(5);
  assert.equal(compared.getCell(3).value, 5);
  assert.equal(compared.getCell(4).value, 8);
  assert.equal(compared.getCell(5).value, 3);
  const review = workbook.getWorksheet('Revisiones').getRow(5);
  assert.equal(review.getCell(5).value, 2);
  assert.equal(review.getCell(7).value, -1);
  assert.equal(review.getCell(10).value, -3);
});

test('el PDF se genera con filtros válidos y rechaza ubicaciones inexistentes', async () => {
  const all = await createInventoryPdf(db);
  const filtered = await createInventoryPdf(db, { locationId: 1, lowStock: true });
  assert.equal(all.subarray(0, 5).toString(), '%PDF-');
  assert.equal(filtered.subarray(0, 5).toString(), '%PDF-');
  await assert.rejects(createInventoryPdf(db, { locationId: 99 }), { statusCode: 404 });
  if (process.env.REPORT_PREVIEW_DIR) {
    fs.mkdirSync(process.env.REPORT_PREVIEW_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.REPORT_PREVIEW_DIR, 'all.pdf'), all);
    fs.writeFileSync(path.join(process.env.REPORT_PREVIEW_DIR, 'filtered.pdf'), filtered);
    const many = Array.from({ length: 40 }, (_, index) => ({ ...products[0], id: index + 1, code: `P${index + 1}`, name: `Fertilizante ${index + 1} con presentación de prueba` }));
    const largeDb = { $transaction: async fn => fn({ ...tx, product: { findMany: async () => many } }) };
    fs.writeFileSync(path.join(process.env.REPORT_PREVIEW_DIR, 'multipage.pdf'), await createInventoryPdf(largeDb));
  }
});
