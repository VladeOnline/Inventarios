require('dotenv').config();
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/db');
const { hashPassword, signToken } = require('../src/auth');

async function main() {
  const token = randomUUID();
  const created = [];
  let user, category, product;
  try {
    user = await db.user.create({ data: { name: 'Prueba', email: `invoice-${token}@example.invalid`, passwordHash: await hashPassword('clave-de-prueba-segura'), role: 'ADMIN' } });
    category = await db.category.create({ data: { name: `Factura prueba ${token}` } });
    product = await db.product.create({ data: { code: `FP-${token}`, name: 'Producto de prueba', unit: 'Unid', stock: '10', categoryId: category.id } });
    const auth = `Bearer ${signToken(user)}`;
    const draft = { requestId: randomUUID(), kind: 'DRAFT', customerName: 'Cliente de prueba', currency: 'CRC', saleCondition: 'Credito', creditDays: 60, paymentMethod: 'Transferencia', lines: [{ code: 'PRUEBA', description: 'Producto de prueba', unit: 'Unid', quantity: '5', unitPrice: '43500.00', discount: '0', tax: '2175.00' }, { description: 'Producto dos', unit: 'Unid', quantity: '1.5', unitPrice: '10.00', discount: '1.00', tax: '2.00' }] };
    assert.equal((await request(app).get('/api/invoices')).status, 401);
    const first = await request(app).post('/api/invoices').set('Authorization', auth).send(draft);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    created.push(first.body.id);
    assert.equal(first.body.kind, 'DRAFT');
    assert.equal(first.body.subtotal, '217514');
    assert.equal(first.body.taxTotal, '2177');
    assert.equal(first.body.discountTotal, '1');
    assert.equal(first.body.total, '219691');
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send(draft)).status, 200);
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send({ ...draft, customerName: 'Otra persona' })).status, 409);
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send({ ...draft, requestId: randomUUID(), lines: [{ ...draft.lines[0], discount: '999999' }] })).status, 400);
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send({ ...draft, requestId: randomUUID(), lines: [{ description: 'Producto', unit: 'Unid', quantity: '1', unitPrice: '10' }] })).status, 400);
    const external = { ...draft, requestId: randomUUID(), kind: 'EXTERNAL_RECORDED', externalNumber: 'DEMO-001', externalKey: `DEMO-${token}`, issuedAt: '2026-09-29T14:38:00-06:00' };
    const recorded = await request(app).post('/api/invoices').set('Authorization', auth).send(external);
    assert.equal(recorded.status, 201, JSON.stringify(recorded.body));
    created.push(recorded.body.id);
    assert.equal(recorded.body.kind, 'EXTERNAL_RECORDED');
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send({ ...external, requestId: randomUUID() })).status, 409);
    assert.equal((await request(app).post('/api/invoices').set('Authorization', auth).send({ ...external, requestId: randomUUID(), externalKey: `OTRA-${token}`, issuedAt: '2026-02-30T14:38:00-06:00' })).status, 400);
    const readback = await request(app).get(`/api/invoices/${recorded.body.id}`).set('Authorization', auth);
    assert.equal(readback.status, 200);
    assert.equal(readback.body.lines.length, 2);
    assert.equal(readback.body.externalNumber, 'DEMO-001');
    assert.equal(readback.body.payloadHash, undefined);
    assert.equal((await db.product.findUnique({ where: { id: product.id } })).stock.toString(), '10');
    assert.equal(await db.movement.count({ where: { productId: product.id } }), 0);
    console.log('OK: borrador, registro externo, calculos, validaciones y reintentos.');
  } finally {
    if (created.length) {
      await db.invoiceLine.deleteMany({ where: { invoiceId: { in: created } } });
      await db.invoice.deleteMany({ where: { id: { in: created } } });
    }
    if (user) await db.user.delete({ where: { id: user.id } });
    if (product) await db.product.delete({ where: { id: product.id } });
    if (category) await db.category.delete({ where: { id: category.id } });
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
