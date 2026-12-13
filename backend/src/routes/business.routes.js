const express = require('express');
const { Prisma } = require('@prisma/client');
const db = require('../db');
const { askGemini } = require('../gemini');
const { movementPeriod, matchProducts, normalize } = require('../local-assistant');
const { createInventoryWorkbook } = require('../reports/inventory-workbook');
const { createInventoryPdf } = require('../reports/inventory-pdf');
const { hashPassword, verifyPassword, signToken, verifyToken, tokenMatchesPassword } = require('../auth');
const router = express.Router();
const fail = (status, message) => Object.assign(new Error(message), { statusCode: status });
const required = (value, name, max = 191) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw fail(400, `${name} es obligatorio y debe tener como maximo ${max} caracteres.`);
  return value.trim();
};
const optional = (value, name, max = 191) => value == null || value === '' ? null : required(value, name, max);
const id = value => { const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0) throw fail(400, 'Identificador invalido.'); return n; };
const amount = (value, name, scale = 2) => {
  const text = String(value ?? '');
  if (!new RegExp(`^\\d{1,${14-scale}}(?:\\.\\d{1,${scale}})?$`).test(text)) throw fail(400, `${name} debe ser un numero no negativo valido.`);
  return text;
};
const bool = (value, name) => { if (typeof value !== 'boolean') throw fail(400, `${name} debe ser verdadero o falso.`); return value; };
const email = value => { const result = required(value, 'Correo').toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw fail(400, 'Correo invalido.'); return result; };
const password = value => { if (typeof value !== 'string' || value.length < 12 || value.length > 200) throw fail(400, 'La contrasena debe tener entre 12 y 200 caracteres.'); return value; };
const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, createdAt: user.createdAt });
const exists = async (model, key) => { const record = await model.findUnique({ where: { id: id(key) } }); if (!record) throw fail(404, 'Registro no encontrado.'); return record; };
const partial = (source, fields) => {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw fail(400, 'Se requiere un objeto JSON.');
  const data = {};
  for (const [field, validate] of Object.entries(fields)) if (Object.hasOwn(source, field)) data[field] = validate(source[field]);
  if (!Object.keys(data).length) throw fail(400, 'No se proporcionaron campos validos.');
  return data;
};
const productFields = {
  code: v => required(v, 'Codigo', 100), name: v => required(v, 'Nombre'), unit: v => required(v, 'Unidad', 50),
  categoryId: id, supplierId: v => v === null || v === '' ? null : id(v),
  cost: v => amount(v, 'Costo'), price: v => amount(v, 'Precio'), minimum: v => amount(v, 'Minimo', 3), active: v => bool(v, 'Activo'),
};
const supplierFields = { name: v => required(v, 'Nombre'), contact: v => optional(v, 'Contacto'), phone: v => optional(v, 'Telefono', 60), email: v => v == null || v === '' ? null : email(v), notes: v => optional(v, 'Notas', 5000), active: v => bool(v, 'Activo') };
const productInclude = { category: true, supplier: true, stocks: { include: { location: true }, orderBy: { locationId: 'asc' } } };
const withStatus = p => ({ ...p, status: p.stock.isZero() ? 'empty' : p.stock.lte(p.minimum) ? 'low' : 'available' });

// Limite local de intentos; en despliegues con multiples instancias debe usarse un almacen compartido.
const loginAttempts = new Map();
function loginLimit(req, res, next) {
  const now = Date.now();
  for (const [key, entry] of loginAttempts) if (entry.until <= now) loginAttempts.delete(key);
  const key = req.ip;
  const entry = loginAttempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
  if (entry.count >= 20) return next(fail(429, 'Demasiados intentos. Intentalo de nuevo mas tarde.'));
  entry.count++;
  loginAttempts.set(key, entry);
  next();
}
router.post('/auth/login', loginLimit, async (req, res) => {
  const address = email(req.body?.email);
  const pass = typeof req.body?.password === 'string' && req.body.password.length <= 200 ? req.body.password : '';
  const user = await db.user.findUnique({ where: { email: address } });
  if (!user || !user.active || user.role !== 'ADMIN' || !(await verifyPassword(pass, user.passwordHash))) throw fail(401, 'Credenciales invalidas.');
  loginAttempts.delete(req.ip);
  res.json({ token: signToken(user), user: publicUser(user) });
});
router.use(async (req, res, next) => {
  const match = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  let userId;
  try { if (!match) throw new Error(); userId = verifyToken(match[1]); } catch { return next(fail(401, 'Sesion invalida o vencida.')); }
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.active || user.role !== 'ADMIN' || !tokenMatchesPassword(match[1], user)) return next(fail(401, 'Sesion invalida o vencida.'));
  req.user = user;
  next();
});
router.use('/invoices', require('./invoice.routes'));
router.use('/transfer', require('./transfer.routes'));
router.get('/auth/me', (req, res) => res.json(publicUser(req.user)));
// Una lectura consistente evita guardar productos y ubicaciones de momentos distintos.
router.get('/offline/snapshot', async (req, res) => {
  const snapshot = await db.$transaction(async tx => ({
    products: (await tx.product.findMany({ include: productInclude, orderBy: { name: 'asc' } })).map(withStatus),
    locations: await tx.location.findMany({ orderBy: { name: 'asc' } }),
    categories: await tx.category.findMany({ orderBy: { name: 'asc' } }),
    suppliers: await tx.supplier.findMany({ orderBy: { name: 'asc' } }),
    counts: await tx.inventoryCount.findMany({ include: { items: true }, orderBy: { id: 'desc' } }),
    reviews: await tx.inventoryReview.findMany({ orderBy: { id: 'desc' } }),
    invoices: await tx.invoice.findMany({ include: { lines: true }, orderBy: { id: 'desc' } }),
    movements: await tx.movement.findMany({ orderBy: { id: 'desc' } }),
  }), { isolationLevel: 'RepeatableRead' });
  res.set('Cache-Control', 'no-store').json({ protocol: 1, ownerId: req.user.id, ...snapshot });
});
router.post('/auth/change-password', async (req, res) => {
  if (typeof req.body?.currentPassword !== 'string' || !(await verifyPassword(req.body.currentPassword, req.user.passwordHash))) throw fail(401, 'Contrasena actual incorrecta.');
  await db.user.update({ where: { id: req.user.id }, data: { passwordHash: await hashPassword(password(req.body.newPassword)) } });
  res.json({ message: 'Contrasena actualizada.' });
});
router.get('/locations', async (req, res) => res.json(await db.location.findMany({ orderBy: { name: 'asc' } })));
router.post('/locations', async (req, res) => res.status(201).json(await db.location.create({ data: { name: required(req.body?.name, 'Nombre') } })));
router.patch('/locations/:id', async (req, res) => {
  const location = await exists(db.location, req.params.id);
  const data = partial(req.body, { name: v => required(v, 'Nombre'), active: v => bool(v, 'Activo') });
  if (data.active === false) {
    // Refuse to hide stock in a disabled location.
    const result = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT id FROM Location WHERE id = ${location.id} FOR UPDATE`;
      if (!locked.length) throw fail(404, 'Ubicacion no encontrada.');
      if (await tx.productStock.count({ where: { locationId: location.id, quantity: { not: 0 } } })) throw fail(409, 'La ubicacion tiene existencias; no se puede desactivar.');
      return tx.location.update({ where: { id: location.id }, data });
    });
    return res.json(result);
  }
  res.json(await db.location.update({ where: { id: location.id }, data }));
});
router.get('/categories', async (req, res) => res.json(await db.category.findMany({ orderBy: { name: 'asc' } })));
router.post('/categories', async (req, res) => res.status(201).json(await db.category.create({ data: { name: required(req.body?.name, 'Nombre') } })));
router.patch('/categories/:id', async (req, res) => { const item = await exists(db.category, req.params.id); res.json(await db.category.update({ where: { id: item.id }, data: partial(req.body, { name: v => required(v, 'Nombre') }) })); });
router.get('/suppliers', async (req, res) => res.json(await db.supplier.findMany({ orderBy: { name: 'asc' } })));
router.post('/suppliers', async (req, res) => {
  const data = partial(req.body, supplierFields); data.name = required(req.body?.name, 'Nombre'); delete data.active;
  res.status(201).json(await db.supplier.create({ data }));
});
router.patch('/suppliers/:id', async (req, res) => { const item = await exists(db.supplier, req.params.id); res.json(await db.supplier.update({ where: { id: item.id }, data: partial(req.body, supplierFields) })); });
router.get('/products', async (req, res) => {
  const where = {};
  if (req.query.search) { const q = required(req.query.search, 'Busqueda'); where.OR = [{ name: { contains: q } }, { code: { contains: q } }]; }
  if (req.query.categoryId) where.categoryId = id(req.query.categoryId);
  if (req.query.locationId) where.stocks = { some: { locationId: id(req.query.locationId), quantity: { gt: 0 } } };
  if (req.query.active !== undefined) { if (!['true', 'false'].includes(req.query.active)) throw fail(400, 'Filtro activo invalido.'); where.active = req.query.active === 'true'; }
  let products = (await db.product.findMany({ where, include: productInclude, orderBy: { name: 'asc' } })).map(withStatus);
  if (req.query.status) { if (!['available', 'low', 'empty'].includes(req.query.status)) throw fail(400, 'Estado invalido.'); products = products.filter(p => p.status === req.query.status); }
  res.json(products);
});
router.get('/products/:id', async (req, res) => { const product = await db.product.findUnique({ where: { id: id(req.params.id) }, include: productInclude }); if (!product) throw fail(404, 'Producto no encontrado.'); res.json(withStatus(product)); });
router.post('/products', async (req, res) => {
  const data = partial(req.body, productFields);
  data.code = required(req.body?.code, 'Codigo', 100); data.name = required(req.body?.name, 'Nombre'); data.unit = required(req.body?.unit, 'Unidad', 50); data.categoryId = id(req.body?.categoryId); delete data.active;
  res.status(201).json(withStatus(await db.product.create({ data, include: productInclude })));
});
router.patch('/products/:id', async (req, res) => {
  const product = await exists(db.product, req.params.id);
  const data = partial(req.body, productFields);
  if (data.active === false) {
    const updated = await db.$transaction(async tx => {
      // The conditional update locks the product and prevents hiding stock during concurrent movements.
      const result = await tx.product.updateMany({ where: { id: product.id, stock: 0 }, data });
      if (!result.count) throw fail(409, 'El producto tiene existencias. Registra las salidas necesarias antes de desactivarlo.');
      return tx.product.findUnique({ where: { id: product.id }, include: productInclude });
    });
    return res.json(withStatus(updated));
  }
  res.json(withStatus(await db.product.update({ where: { id: product.id }, data, include: productInclude })));
});
router.get('/movements', async (req, res) => {
  const where = {};
  if (req.query.productId) where.productId = id(req.query.productId);
  if (req.query.locationId) where.locationId = id(req.query.locationId);
  if (req.query.type) { if (!['ENTRY', 'EXIT'].includes(req.query.type)) throw fail(400, 'Tipo invalido.'); where.type = req.query.type; }
  if (req.query.from || req.query.to) {
    where.createdAt = {};
    for (const [key, field] of [['from', 'gte'], ['to', 'lte']]) if (req.query[key]) { const date = new Date(req.query[key]); if (isNaN(date.getTime())) throw fail(400, 'Fecha invalida.'); where.createdAt[field] = date; }
    if (where.createdAt.gte && where.createdAt.lte && where.createdAt.gte > where.createdAt.lte) throw fail(400, 'Rango de fechas invalido.');
  }
  const take = req.query.limit ? id(req.query.limit) : 100;
  if (take > 500) throw fail(400, 'El limite maximo es 500.');
  res.json(await db.movement.findMany({ where, include: { product: true, location: true, user: { select: { id: true, name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take }));
});
// Each operation is committed independently. requestId makes retries safe.
async function registerMovement(body, user, offline = false) {
  const requestId = required(body?.requestId, 'Identificador de solicitud');
  const productId = id(body?.productId);
  const locationId = id(body?.locationId);
  const type = body?.type;
  if (!['ENTRY', 'EXIT'].includes(type)) throw fail(400, 'Tipo de movimiento invalido.');
  const quantity = amount(body?.quantity, 'Cantidad', 3);
  if (new Prisma.Decimal(quantity).lte(0)) throw fail(400, 'La cantidad debe ser mayor que cero.');
  const note = optional(body?.note, 'Nota', 500);
  const expected = offline && body?.expectedQuantity != null ? amount(body.expectedQuantity, 'Existencia anterior', 3) : null;
  let occurredAt = null;
  if (offline && body?.occurredAt != null) {
    if (typeof body.occurredAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(body.occurredAt)) throw fail(400, 'Fecha de movimiento invalida.');
    occurredAt = new Date(body.occurredAt);
    if (Number.isNaN(occurredAt.getTime()) || occurredAt.toISOString() !== body.occurredAt) throw fail(400, 'Fecha de movimiento invalida.');
  }
  const replay = existing => {
    if (existing.userId !== user.id || existing.productId !== productId || existing.locationId !== locationId || existing.type !== type || !existing.quantity.equals(quantity) || existing.note !== note || (occurredAt && new Date(existing.createdAt).getTime() !== occurredAt.getTime())) throw fail(409, 'Identificador de solicitud ya utilizado.');
    return { movement: existing, replayed: true };
  };
  const existing = await db.movement.findUnique({ where: { requestId } });
  if (existing) return replay(existing);
  try {
    const movement = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT id, active FROM Location WHERE id = ${locationId} FOR UPDATE`;
      if (!locked.length || !locked[0].active) throw fail(409, 'Ubicacion inexistente o inactiva.');
      const product = await tx.product.findUnique({ where: { id: productId }, select: { active: true } });
      if (!product?.active) throw fail(409, 'Producto inexistente o inactivo.');
      await tx.productStock.upsert({ where: { productId_locationId: { productId, locationId } }, create: { productId, locationId, quantity: 0 }, update: {} });
      if (expected !== null) {
        const current = await tx.productStock.findUnique({ where: { productId_locationId: { productId, locationId } }, select: { quantity: true } });
        if (!current.quantity.equals(expected)) throw fail(409, 'La existencia cambió en el servidor. Revisa este movimiento antes de continuar.');
      }
      const balance = await tx.productStock.updateMany({ where: { productId, locationId, ...(type === 'EXIT' ? { quantity: { gte: quantity } } : {}) }, data: { quantity: type === 'ENTRY' ? { increment: quantity } : { decrement: quantity } } });
      if (!balance.count) throw fail(409, 'Existencias insuficientes en esta ubicacion.');
      const updated = await tx.product.updateMany({ where: { id: productId, active: true }, data: { stock: type === 'ENTRY' ? { increment: quantity } : { decrement: quantity } } });
      if (!updated.count) throw fail(409, 'Producto inexistente o inactivo.');
      return tx.movement.create({ data: { requestId, productId, locationId, userId: user.id, type, quantity, note, ...(occurredAt ? { createdAt: occurredAt } : {}) } });
    });
    return { movement, replayed: false };
  } catch (error) {
    if (error.code === 'P2002' || error.statusCode === 409) { const found = await db.movement.findUnique({ where: { requestId } }); if (found) return replay(found); }
    throw error;
  }
}
router.post('/movements', async (req, res) => {
  const result = await registerMovement(req.body, req.user);
  res.status(result.replayed ? 200 : 201).json(result.movement);
});
// A conflict does not block other queued operations. Clients must keep rejected items for review.
router.post('/sync/movements', async (req, res) => {
  if (!Array.isArray(req.body?.movements) || req.body.movements.length < 1 || req.body.movements.length > 100) throw fail(400, 'Envie entre 1 y 100 movimientos.');
  const results = [];
  for (const entry of req.body.movements) {
    try {
      const result = await registerMovement(entry, req.user, true);
      results.push({ requestId: entry.requestId, status: result.replayed ? 'already_applied' : 'applied', movement: result.movement });
    } catch (error) {
      if (!error.statusCode || error.statusCode >= 500) throw error;
      results.push({ requestId: typeof entry?.requestId === 'string' ? entry.requestId : null, status: 'rejected', code: error.statusCode, message: error.message });
    }
  }
  res.json({ results });
});
// The last observation can be either a review or an older complete inventory count.
async function latestObservation(client, productId, locationId) {
  const [review, countItem] = await Promise.all([
    client.inventoryReview.findFirst({ where: { productId, locationId }, orderBy: { id: 'desc' } }),
    client.inventoryCountItem.findFirst({ where: { productId, locationId }, orderBy: { countId: 'desc' }, include: { count: { select: { createdAt: true } } } }),
  ]);
  if (countItem && (!review || countItem.count.createdAt > review.createdAt)) return { quantity: countItem.quantity, createdAt: countItem.count.createdAt };
  return review ? { quantity: review.quantity, createdAt: review.createdAt } : null;
}
router.get('/inventory-reviews/latest', async (req, res) => {
  const productId = id(req.query.productId), locationId = id(req.query.locationId);
  res.json({ previous: await latestObservation(db, productId, locationId) });
});
router.get('/inventory-reviews', async (req, res) => {
  res.json(await db.inventoryReview.findMany({ orderBy: { id: 'desc' }, take: 50 }));
});
router.post('/inventory-reviews', async (req, res) => {
  const requestId = required(req.body?.requestId, 'Identificador de solicitud');
  const productId = id(req.body?.productId), locationId = id(req.body?.locationId);
  const quantity = amount(req.body?.quantity, 'Cantidad', 3);
  const replay = existing => {
    if (existing.productId !== productId || existing.locationId !== locationId || !existing.quantity.equals(quantity)) throw fail(409, 'Identificador de solicitud ya utilizado.');
    return res.json(existing);
  };
  const existing = await db.inventoryReview.findUnique({ where: { requestId } });
  if (existing) return replay(existing);
  try {
    const result = await db.$transaction(async tx => {
      // Movements also lock the location first, keeping this balance snapshot consistent.
      const locked = await tx.$queryRaw`SELECT id, name, active FROM Location WHERE id = ${locationId} FOR UPDATE`;
      if (!locked.length || !locked[0].active) throw fail(409, 'Ubicacion inexistente o inactiva.');
      const lockedProduct = await tx.$queryRaw`SELECT id, active FROM Product WHERE id = ${productId} FOR UPDATE`;
      if (!lockedProduct.length || !lockedProduct[0].active) throw fail(409, 'Producto inexistente o inactivo.');
      const product = await tx.product.findUnique({ where: { id: productId }, select: { name: true, unit: true, active: true } });
      if (!product?.active) throw fail(409, 'Producto inexistente o inactivo.');
      const [stock, previous] = await Promise.all([
        tx.productStock.findUnique({ where: { productId_locationId: { productId, locationId } } }),
        latestObservation(tx, productId, locationId),
      ]);
      return tx.inventoryReview.create({ data: { requestId, productId, locationId, productName: product.name, productUnit: product.unit, locationName: locked[0].name, quantity, systemQuantity: stock?.quantity ?? new Prisma.Decimal(0), previousQuantity: previous?.quantity ?? null, previousAt: previous?.createdAt ?? null } });
    });
    res.status(201).json(result);
  } catch (error) {
    if (error.code === 'P2002') { const found = await db.inventoryReview.findUnique({ where: { requestId } }); if (found) return replay(found); }
    throw error;
  }
});
// Complete physical counts remain available for existing history and comparisons.
router.get('/inventory-counts', async (req, res) => {
  res.json(await db.inventoryCount.findMany({ orderBy: { id: 'desc' }, take: 100, select: { id: true, createdAt: true, note: true, _count: { select: { items: true } } } }));
});
router.get('/inventory-counts/:id', async (req, res) => {
  const count = await db.inventoryCount.findUnique({ where: { id: id(req.params.id) }, include: { items: true } });
  if (!count) throw fail(404, 'Conteo no encontrado.');
  const previous = await db.inventoryCount.findFirst({ where: { id: { lt: count.id } }, orderBy: { id: 'desc' }, include: { items: true } });
  res.json({ count, previous });
});
router.post('/inventory-counts', async (req, res) => {
  const requestId = required(req.body?.requestId, 'Identificador de solicitud');
  const note = optional(req.body?.note, 'Nota', 500);
  if (!Array.isArray(req.body?.items) || !req.body.items.length || req.body.items.length > 10000) throw fail(400, 'Envie entre 1 y 10000 cantidades contadas.');
  const items = req.body.items.map(item => ({ productId: id(item?.productId), locationId: id(item?.locationId), quantity: amount(item?.quantity, 'Cantidad', 3) }));
  const key = item => `${item.productId}:${item.locationId}`;
  const keys = new Set(items.map(key));
  if (keys.size !== items.length) throw fail(400, 'Hay productos y ubicaciones duplicados.');
  const replay = existing => {
    const byKey = new Map(existing.items.map(item => [key(item), item]));
    if (existing.note !== note || byKey.size !== items.length || items.some(item => !byKey.has(key(item)) || !byKey.get(key(item)).quantity.equals(item.quantity))) throw fail(409, 'Identificador de solicitud ya utilizado.');
    return res.json(existing);
  };
  const existing = await db.inventoryCount.findUnique({ where: { requestId }, include: { items: true } });
  if (existing) return replay(existing);
  try {
    const result = await db.$transaction(async tx => {
      // Serializes submissions for the one application user.
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${req.user.id} FOR UPDATE`;
      const products = await tx.product.findMany({ where: { active: true }, select: { id: true, name: true, unit: true } });
      const locations = await tx.location.findMany({ where: { active: true }, select: { id: true, name: true } });
      if (!products.length || !locations.length) throw fail(409, 'Se necesitan productos y ubicaciones activos.');
      if (items.length !== products.length * locations.length) throw fail(400, 'Incluya una cantidad para cada producto y ubicacion activos, incluso si es cero.');
      const productMap = new Map(products.map(p => [p.id, p]));
      const locationMap = new Map(locations.map(l => [l.id, l]));
      if (items.some(item => !productMap.has(item.productId) || !locationMap.has(item.locationId))) throw fail(400, 'El conteo incluye productos o ubicaciones inactivos o inexistentes.');
      const count = await tx.inventoryCount.create({ data: { requestId, note, items: { create: items.map(item => ({ ...item, productName: productMap.get(item.productId).name, productUnit: productMap.get(item.productId).unit, locationName: locationMap.get(item.locationId).name })) } }, include: { items: true } });
      return count;
    });
    return res.status(201).json(result);
  } catch (error) {
    if (error.code === 'P2002') { const found = await db.inventoryCount.findUnique({ where: { requestId }, include: { items: true } }); if (found) return replay(found); }
    throw error;
  }
});
// Quote every CSV cell and neutralize spreadsheet formula prefixes in text fields.
function csvText(value, numeric = false) {
  let text = String(value ?? '');
  if (!numeric && (/^[\s\x00-\x1f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
router.get('/reports/inventory.xlsx', async (req, res) => {
  const buffer = await createInventoryWorkbook(db);
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', 'attachment; filename="inventario-rancho-grande.xlsx"');
  res.send(Buffer.from(buffer));
});
router.get('/reports/inventory.pdf', async (req, res) => {
  const locationId = req.query.locationId === undefined || req.query.locationId === '' ? undefined : id(req.query.locationId);
  if (req.query.lowStock !== undefined && !['true', 'false'].includes(req.query.lowStock)) throw fail(400, 'Filtro de existencias bajas invalido.');
  const buffer = await createInventoryPdf(db, { locationId, lowStock: req.query.lowStock === 'true' });
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', 'attachment; filename="inventario-rancho-grande.pdf"');
  res.send(buffer);
});
router.get('/reports/inventory.csv', async (req, res) => {
  const products = await db.product.findMany({ where: { active: true }, include: productInclude, orderBy: { name: 'asc' } });
  const rows = [['Codigo', 'Producto', 'Categoria', 'Proveedor', 'Ubicacion', 'Unidad', 'Existencia', 'Minimo general', 'Costo', 'Precio', 'Valor de inventario', 'Utilidad potencial'],
    ...products.flatMap(p => (p.stocks.length ? p.stocks : [{ location: { name: 'Sin existencias' }, quantity: new Prisma.Decimal(0) }]).map(stock => [p.code, p.name, p.category.name, p.supplier?.name ?? '', stock.location.name, p.unit, stock.quantity.toString(), p.minimum.toString(), p.cost.toFixed(2), p.price.toFixed(2), stock.quantity.mul(p.cost).toFixed(2), stock.quantity.mul(p.price.minus(p.cost)).toFixed(2)]))];
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="inventario.csv"');
  res.send('\uFEFF' + rows.map((row, rowIndex) => row.map((cell, index) => csvText(cell, rowIndex > 0 && index >= 6)).join(',')).join('\r\n') + '\r\n');
});
router.get('/reports/inventory', async (req, res) => {
  const products = await db.product.findMany({ where: { active: true }, include: productInclude, orderBy: { name: 'asc' } });
  res.json(products.map(p => ({ ...withStatus(p), inventoryCost: p.stock.mul(p.cost).toFixed(2), potentialGrossProfit: p.stock.mul(p.price.minus(p.cost)).toFixed(2) })));
});
router.get('/reports/categories', async (req, res) => {
  const products = await db.product.findMany({ where: { active: true }, include: { category: true } });
  const groups = new Map();
  for (const p of products) {
    const item = groups.get(p.categoryId) || { categoryId: p.categoryId, category: p.category.name, products: 0, lowStock: 0, inventoryCost: new Prisma.Decimal(0) };
    item.products++; if (p.stock.lte(p.minimum)) item.lowStock++;
    item.inventoryCost = item.inventoryCost.plus(p.stock.mul(p.cost));
    groups.set(p.categoryId, item);
  }
  res.json([...groups.values()].map(item => ({ ...item, inventoryCost: item.inventoryCost.toFixed(2) })));
});
router.post('/assistant/gemini', async (req, res) => {
  const query = required(req.body?.query, 'Consulta', 500);
  if (req.body?.includeInventory !== undefined && typeof req.body.includeInventory !== 'boolean') throw fail(400, 'La opcion de inventario debe ser verdadera o falsa.');
  const history = req.body?.history ?? [];
  if (!Array.isArray(history) || history.length > 12 || history.some(item => !item || !['user', 'assistant'].includes(item.role) || typeof item.text !== 'string' || item.text.length > 1000)) throw fail(400, 'Historial de conversación inválido.');
  let inventory;
  if (req.body?.includeInventory) {
    const products = await db.product.findMany({ where: { active: true }, select: { code: true, name: true, unit: true, stock: true, minimum: true, stocks: { select: { quantity: true, location: { select: { name: true } } } } }, take: 201, orderBy: { name: 'asc' } });
    if (products.length > 200) throw fail(400, 'Hay más de 200 productos; la consulta con inventario todavía no admite catálogos mayores.');
    inventory = products;
  }
  const answer = await askGemini(query, { inventory, history, actions: true });
  if (!answer.available) return res.status(503).json({ message: answer.reason === 'not_configured' ? 'Gemini no esta configurado. Puedes usar las consultas locales.' : 'Gemini no esta disponible. Puedes usar las consultas locales.', reason: answer.reason });
  res.json({ type: 'gemini', message: answer.answer, ...(answer.proposal ? { proposal: answer.proposal } : {}) });
});
router.get('/assistant/gemini/status', async (req, res) => {
  const answer = await askGemini('Responde únicamente: OK');
  res.json({ available: answer.available, reason: answer.reason || null });
});
router.post('/assistant/query', async (req, res) => {
  const query = required(req.body?.query, 'Consulta', 500).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/agotad|baj[oa]s? (stock|existencia)|poc[oa]s? (stock|existencia)|alerta/.test(query)) {
    const products = await db.product.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
    const alerts = products.filter(p => p.stock.lte(p.minimum)).map(p => ({ id: p.id, code: p.code, name: p.name, stock: p.stock, minimum: p.minimum, unit: p.unit }));
    return res.json({ type: 'stock_alerts', message: alerts.length ? `Hay ${alerts.length} productos con existencias bajas o agotadas.` : 'No hay productos con existencias bajas o agotadas.', products: alerts });
  }
  if (/movimiento|entrada|salida/.test(query)) {
    const period = movementPeriod(query);
    if (period?.error) return res.json({ type: 'unsupported', message: period.error });
    const entry = /\bentradas?\b/.test(query), exit = /\bsalidas?\b/.test(query);
    const where = { ...(period ? { createdAt: { gte: period.start, lt: period.end } } : {}), ...(entry !== exit ? { type: entry ? 'ENTRY' : 'EXIT' } : {}) };
    const limit = period ? 100 : 10;
    const movements = await db.movement.findMany({ where, take: limit + 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { product: { select: { name: true, unit: true } }, location: { select: { name: true } } } });
    const extra = movements.length > limit;
    return res.json({ type: 'recent_movements', message: `${period ? `Período: ${period.label} (hora de Costa Rica).` : 'Últimos movimientos, sin filtro de fechas.'} ${entry !== exit ? (entry ? 'Solo entradas.' : 'Solo salidas.') : 'Entradas y salidas.'} ${extra ? `Se muestran los ${limit} más recientes; hay más resultados.` : `Se muestran ${movements.length} movimientos.`}`, movements: movements.slice(0, limit) });
  }
  const products = await db.product.findMany({ where: { active: true }, select: { code: true, name: true, unit: true, stock: true, stocks: { select: { quantity: true, location: { select: { name: true } } } } }, orderBy: { name: 'asc' } });
  const matches = matchProducts(query, products);
  if (matches.length) {
    const locations = await db.location.findMany({ where: { active: true }, select: { name: true } });
    const selected = locations.filter(l => (` ${normalize(query).replace(/[^a-z0-9]+/g, ' ')} `).includes(` ${normalize(l.name).replace(/[^a-z0-9]+/g, ' ')} `));
    const shown = matches.slice(0, 10);
    const lines = shown.map(p => {
      const stocks = selected.length ? selected : locations;
      const details = stocks.map(l => `${l.name}: ${p.stocks.find(s => s.location.name === l.name)?.quantity ?? 0} ${p.unit}`).join('; ');
      return `${p.name} (${p.code}) — ${details || 'sin ubicaciones activas'}; total general: ${p.stock} ${p.unit}.`;
    });
    return res.json({ type: 'product_stock', message: `${matches.length > 1 ? `Encontré ${matches.length} productos. ` : ''}${lines.join('\n')}${matches.length > 10 ? '\nSe muestran los primeros 10; usa un nombre o código más específico.' : ''}` });
  }
  return res.json({ type: 'unsupported', message: 'No encontré el producto o no entendí la consulta. Prueba con su nombre o código, «productos con bajo stock» o «salidas de esta semana».' });
});
router.get('/reports/summary', async (req, res) => {
  const products = await db.product.findMany({ where: { active: true } });
  const inventoryCost = products.reduce((sum, p) => sum.plus(p.stock.mul(p.cost)), new Prisma.Decimal(0));
  const potentialGrossProfit = products.reduce((sum, p) => sum.plus(p.stock.mul(p.price.minus(p.cost))), new Prisma.Decimal(0));
  res.json({ products: products.length, lowStock: products.filter(p => p.stock.lte(p.minimum)).length, inventoryCost: inventoryCost.toFixed(2), potentialGrossProfit: potentialGrossProfit.toFixed(2) });
});
module.exports = router;
