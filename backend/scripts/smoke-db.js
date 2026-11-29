require('dotenv').config();
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/db');
const { hashPassword } = require('../src/auth');
async function main() {
  const suffix = randomUUID();
  let user, category, product;
  try {
    user = await db.user.create({ data: { name: 'Prueba temporal', email: `test-${suffix}@example.invalid`, passwordHash: await hashPassword('prueba-temporal-segura'), role: 'ADMIN' } });
    const login = await request(app).post('/api/auth/login').send({ email: user.email, password: 'prueba-temporal-segura' });
    assert.equal(login.status, 200);
    const token = `Bearer ${login.body.token}`;
    const categoryResponse = await request(app).post('/api/categories').set('Authorization', token).send({ name: `Prueba ${suffix}` });
    assert.equal(categoryResponse.status, 201);
    category = categoryResponse.body;
    const productResponse = await request(app).post('/api/products').set('Authorization', token).send({ code: suffix, name: 'Producto temporal', unit: 'unidad', categoryId: category.id, minimum: 2, cost: 5, price: 8 });
    assert.equal(productResponse.status, 201);
    product = productResponse.body;
    const location = await db.location.findFirstOrThrow({ where: { name: 'Casa', active: true } });
    const entry = { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: 4 };
    assert.equal((await request(app).post('/api/movements').set('Authorization', token).send(entry)).status, 201);
    assert.equal((await request(app).post('/api/movements').set('Authorization', token).send(entry)).status, 200);
    assert.equal((await request(app).post('/api/movements').set('Authorization', token).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: 5 })).status, 409);
    assert.equal((await request(app).post('/api/movements').set('Authorization', token).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: 1 })).status, 201);
    const finalProduct = await db.product.findUnique({ where: { id: product.id } });
    assert.equal(finalProduct.stock.toString(), '3');
    console.log('OK: autenticacion, persistencia, reintento, salida y proteccion de existencias.');
  } finally {
    if (product) { await db.movement.deleteMany({ where: { productId: product.id } }); await db.productStock.deleteMany({ where: { productId: product.id } }); await db.product.delete({ where: { id: product.id } }); }
    if (category) await db.category.delete({ where: { id: category.id } });
    if (user) await db.user.delete({ where: { id: user.id } });
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
