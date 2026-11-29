require('dotenv').config();
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const request = require('supertest');
const ExcelJS = require('exceljs');
const app = require('../src/app');
const db = require('../src/db');
const { hashPassword } = require('../src/auth');
async function main() {
  const suffix = randomUUID();
  let admin, operator, category, supplier, product, location, secondLocation;
  const createdCountIds = [];
  const check = (res, status) => { assert.equal(res.status, status, `${res.req?.method} ${res.req?.path}: ${JSON.stringify(res.body)}`); return res.body; };
  try {
    admin = await db.user.create({ data: { name: 'Prueba temporal', email: `admin-${suffix}@example.invalid`, passwordHash: await hashPassword('prueba-temporal-segura'), role: 'ADMIN' } });
    const login = check(await request(app).post('/api/auth/login').send({ email: admin.email, password: 'prueba-temporal-segura' }), 200);
    const auth = `Bearer ${login.token}`;
    check(await request(app).get('/api/products'), 401);
    operator = await db.user.create({ data: { name: 'Usuario no autorizado', email: `operator-${suffix}@example.invalid`, passwordHash: await hashPassword('otra-clave-segura'), role: 'OPERATOR' } });
    check(await request(app).post('/api/auth/login').send({ email: operator.email, password: 'otra-clave-segura' }), 401);
    check(await request(app).get('/api/users').set('Authorization', auth), 404);
    location = check(await request(app).post('/api/locations').set('Authorization', auth).send({ name: `Bodega prueba ${suffix}` }), 201);
    secondLocation = check(await request(app).post('/api/locations').set('Authorization', auth).send({ name: `Otra bodega ${suffix}` }), 201);
    category = check(await request(app).post('/api/categories').set('Authorization', auth).send({ name: `Prueba ${suffix}` }), 201);
    check(await request(app).patch(`/api/categories/${category.id}`).set('Authorization', auth).send({ name: `Editado ${suffix}` }), 200);
    supplier = check(await request(app).post('/api/suppliers').set('Authorization', auth).send({ name: `Proveedor ${suffix}` }), 201);
    check(await request(app).patch(`/api/suppliers/${supplier.id}`).set('Authorization', auth).send({ contact: 'Contacto' }), 200);
    product = check(await request(app).post('/api/products').set('Authorization', auth).send({ code: suffix, name: 'Producto temporal', unit: 'unidad', categoryId: category.id, supplierId: supplier.id, minimum: '2', cost: '5.00', price: '8.00' }), 201);
    check(await request(app).patch(`/api/products/${product.id}`).set('Authorization', auth).send({ price: '9.50', stock: 1000 }), 200);
    assert.equal((await db.product.findUnique({ where: { id: product.id } })).stock.toString(), '0');
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: -1 }), 400);
    const entry = { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: '4.000' };
    check(await request(app).post('/api/movements').set('Authorization', auth).send(entry), 201);
    check(await request(app).post('/api/movements').set('Authorization', auth).send(entry), 200);
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ ...entry, quantity: '3' }), 409);
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: 5 }), 409);
    const duplicate = { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: 1 };
    const responses = await Promise.all([request(app).post('/api/movements').set('Authorization', auth).send(duplicate), request(app).post('/api/movements').set('Authorization', auth).send(duplicate)]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
    const exits = await Promise.all([1, 2].map(() => request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: 4 })));
    assert.deepEqual(exits.map(r => r.status).sort(), [201, 409]);
    const finalProduct = check(await request(app).get(`/api/products/${product.id}`).set('Authorization', auth), 200);
    assert.equal(finalProduct.stock, '1'); assert.equal(finalProduct.status, 'low');
    const report = check(await request(app).get('/api/reports/inventory').set('Authorization', auth), 200).find(p => p.id === product.id);
    assert.equal(report.inventoryCost, '5.00'); assert.equal(report.potentialGrossProfit, '4.50');
    const groups = check(await request(app).get('/api/reports/categories').set('Authorization', auth), 200);
    assert.equal(groups.find(g => g.categoryId === category.id).inventoryCost, '5.00');
    const answer = check(await request(app).post('/api/assistant/query').set('Authorization', auth).send({ query: 'Qu? productos tienen bajo stock?' }), 200);
    assert.ok(answer.products.some(p => p.id === product.id));
    assert.equal(check(await request(app).get(`/api/products?search=${suffix}`).set('Authorization', auth), 200).length, 1);
    assert.equal(check(await request(app).get(`/api/movements?productId=${product.id}`).set('Authorization', auth), 200).length, 3);
    check(await request(app).patch(`/api/products/${product.id}`).set('Authorization', auth).send({ name: '=2+2' }), 200);
    const csv = await request(app).get('/api/reports/inventory.csv').set('Authorization', auth);
    assert.equal(csv.status, 200);
    assert.match(csv.headers['content-type'], /text\/csv/);
    assert.ok(csv.text.includes("'=2+2"));
    const batch = [
      { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: '2' },
      { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: '9' },
      { requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: '1' },
    ];
    const sync = check(await request(app).post('/api/sync/movements').set('Authorization', auth).send({ movements: batch }), 200);
    assert.deepEqual(sync.results.map(item => item.status), ['applied', 'rejected', 'applied']);
    const retry = check(await request(app).post('/api/sync/movements').set('Authorization', auth).send({ movements: batch }), 200);
    assert.deepEqual(retry.results.map(item => item.status), ['already_applied', 'rejected', 'already_applied']);
    assert.equal((await db.product.findUnique({ where: { id: product.id } })).stock.toString(), '2');
    check(await request(app).post('/api/sync/movements').set('Authorization', auth).send({ movements: [] }), 400);
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: secondLocation.id, type: 'ENTRY', quantity: 7 }), 201);
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'EXIT', quantity: 3 }), 409);
    check(await request(app).patch(`/api/locations/${secondLocation.id}`).set('Authorization', auth).send({ active: false }), 409);
    const stocked = check(await request(app).get(`/api/products/${product.id}`).set('Authorization', auth), 200);
    assert.equal(stocked.stock, '9');
    assert.equal(stocked.stocks.find(x => x.locationId === location.id).quantity, '2');
    assert.equal(stocked.stocks.find(x => x.locationId === secondLocation.id).quantity, '7');
    const activeLocations = await db.location.findMany({ where: { active: true } });
    const activeProducts = await db.product.findMany({ where: { active: true } });
    const countItems = activeProducts.flatMap(p => activeLocations.map(l => ({ productId: p.id, locationId: l.id, quantity: p.id === product.id && l.id === location.id ? '4' : '0' })));
    const count1Body = { requestId: randomUUID(), items: countItems };
    const count1 = check(await request(app).post('/api/inventory-counts').set('Authorization', auth).send(count1Body), 201);
    createdCountIds.push(count1.id);
    assert.equal(check(await request(app).post('/api/inventory-counts').set('Authorization', auth).send(count1Body), 200).id, count1.id);
    check(await request(app).post('/api/inventory-counts').set('Authorization', auth).send({ ...count1Body, note: 'cambiado' }), 409);
    const count2Items = countItems.map(item => item.productId === product.id && item.locationId === location.id ? { ...item, quantity: '2' } : item);
    const count2 = check(await request(app).post('/api/inventory-counts').set('Authorization', auth).send({ requestId: randomUUID(), items: count2Items }), 201);
    createdCountIds.push(count2.id);
    assert.equal(check(await request(app).get(`/api/inventory-counts/${count2.id}`).set('Authorization', auth), 200).previous.id, count1.id);
    assert.equal((await db.product.findUnique({ where: { id: product.id } })).stock.toString(), '9');
    check(await request(app).post('/api/inventory-counts').set('Authorization', auth).send({ requestId: randomUUID(), items: [countItems[0]] }), 400);
    const excelResponse = await request(app).get('/api/reports/inventory.xlsx').set('Authorization', auth).buffer(true).parse((response, callback) => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => callback(null, Buffer.concat(chunks))); response.on('error', callback);
    });
    assert.equal(excelResponse.status, 200);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(excelResponse.body);
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Inventario', 'Conteos fisicos', 'Comparacion', 'Productos', 'Movimientos', 'Proveedores', 'Categorias', 'Ubicaciones']);
    const sheet = workbook.getWorksheet('Inventario');
    const headers = sheet.getRow(1).values;
    const locationColumn = headers.indexOf(location.name), secondColumn = headers.indexOf(secondLocation.name);
    assert.ok(locationColumn > 0 && secondColumn > 0);
    const productRow = sheet.getRows(2, sheet.rowCount - 1).find(row => row.getCell(1).value === '=2+2');
    assert.equal(productRow.getCell(locationColumn).value, 2);
    assert.equal(productRow.getCell(secondColumn).value, 7);
    assert.equal(productRow.getCell(headers.indexOf('Total')).value, 9);
    assert.equal(productRow.getCell(headers.indexOf('Inventario anterior')).value, null);
    assert.equal(productRow.getCell(headers.indexOf('Facturar')).value, null);
    assert.equal(productRow.getCell(1).type, ExcelJS.ValueType.String);
    const compareSheet = workbook.getWorksheet('Comparacion');
    const compared = compareSheet.getRows(2, compareSheet.rowCount - 1).find(row => row.getCell(1).value === '=2+2');
    assert.equal(compared.getCell(3).value, 2); assert.equal(compared.getCell(4).value, 4); assert.equal(compared.getCell(5).value, 2);
    check(await request(app).patch(`/api/products/${product.id}`).set('Authorization', auth).send({ active: false }), 200);
    check(await request(app).post('/api/movements').set('Authorization', auth).send({ requestId: randomUUID(), productId: product.id, locationId: location.id, type: 'ENTRY', quantity: 1 }), 409);
    check(await request(app).post('/api/auth/change-password').set('Authorization', auth).send({ currentPassword: 'prueba-temporal-segura', newPassword: 'nueva-clave-segura' }), 200);
    check(await request(app).get('/api/auth/me').set('Authorization', auth), 401);
    const renewed = check(await request(app).post('/api/auth/login').send({ email: admin.email, password: 'nueva-clave-segura' }), 200);
    check(await request(app).get('/api/auth/me').set('Authorization', `Bearer ${renewed.token}`), 200);
    console.log('OK: cuenta unica, catalogos, validaciones, reportes, concurrencia y sincronizacion de movimientos.');
  } finally {
    if (createdCountIds.length) { await db.inventoryCountItem.deleteMany({ where: { countId: { in: createdCountIds } } }); await db.inventoryCount.deleteMany({ where: { id: { in: createdCountIds } } }); }
    if (product) { await db.movement.deleteMany({ where: { productId: product.id } }); await db.productStock.deleteMany({ where: { productId: product.id } }); await db.product.delete({ where: { id: product.id } }); }
    if (location) await db.location.delete({ where: { id: location.id } });
    if (secondLocation) await db.location.delete({ where: { id: secondLocation.id } });
    if (category) await db.category.delete({ where: { id: category.id } });
    if (supplier) await db.supplier.delete({ where: { id: supplier.id } });
    if (operator) await db.user.delete({ where: { id: operator.id } });
    if (admin) await db.user.delete({ where: { id: admin.id } });
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
