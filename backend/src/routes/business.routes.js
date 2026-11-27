const express = require('express');
const { Prisma } = require('@prisma/client');
const db = require('../db');
const { verifyPassword, signToken, verifyToken } = require('../auth');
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
const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role });

router.post('/auth/login', async (req, res) => {
  const email = required(req.body.email, 'Correo').toLowerCase();
  const password = required(req.body.password, 'Contrasena', 200);
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) throw fail(401, 'Credenciales invalidas.');
  res.json({ token: signToken(user), user: publicUser(user) });
});
router.use(async (req, res, next) => {
  try {
    const match = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (!match) throw new Error('missing');
    const user = await db.user.findUnique({ where: { id: verifyToken(match[1]) } });
    if (!user?.active) throw new Error('inactive');
    req.user = user;
    next();
  } catch { next(fail(401, 'Sesion invalida o vencida.')); }
});
router.get('/auth/me', (req, res) => res.json(publicUser(req.user)));
router.get('/categories', async (req, res) => res.json(await db.category.findMany({ orderBy: { name: 'asc' } })));
router.post('/categories', async (req, res) => res.status(201).json(await db.category.create({ data: { name: required(req.body.name, 'Nombre') } })));
router.get('/suppliers', async (req, res) => res.json(await db.supplier.findMany({ orderBy: { name: 'asc' } })));
router.post('/suppliers', async (req, res) => {
  const data = { name: required(req.body.name, 'Nombre'), contact: optional(req.body.contact, 'Contacto'), phone: optional(req.body.phone, 'Telefono', 60), email: optional(req.body.email, 'Correo'), notes: optional(req.body.notes, 'Notas', 5000) };
  res.status(201).json(await db.supplier.create({ data }));
});
router.get('/products', async (req, res) => {
  const products = await db.product.findMany({ include: { category: true, supplier: true }, orderBy: { name: 'asc' } });
  res.json(products.map(p => ({ ...p, status: Number(p.stock) === 0 ? 'empty' : Number(p.stock) <= Number(p.minimum) ? 'low' : 'available' })));
});
router.post('/products', async (req, res) => {
  const data = { code: required(req.body.code, 'Codigo', 100), name: required(req.body.name, 'Nombre'), unit: required(req.body.unit, 'Unidad', 50), categoryId: id(req.body.categoryId), supplierId: req.body.supplierId ? id(req.body.supplierId) : null, cost: amount(req.body.cost ?? 0, 'Costo'), price: amount(req.body.price ?? 0, 'Precio'), minimum: amount(req.body.minimum ?? 0, 'Minimo', 3) };
  res.status(201).json(await db.product.create({ data, include: { category: true, supplier: true } }));
});
router.get('/movements', async (req, res) => res.json(await db.movement.findMany({ include: { product: true, user: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: 500 })));
router.post('/movements', async (req, res) => {
  const requestId = required(req.body.requestId, 'Identificador de solicitud');
  const productId = id(req.body.productId);
  const type = req.body.type;
  if (!['ENTRY', 'EXIT'].includes(type)) throw fail(400, 'Tipo de movimiento invalido.');
  const quantity = amount(req.body.quantity, 'Cantidad', 3);
  if (Number(quantity) <= 0) throw fail(400, 'La cantidad debe ser mayor que cero.');
  const note = optional(req.body.note, 'Nota', 500);
  const existing = await db.movement.findUnique({ where: { requestId } });
  if (existing) {
    if (existing.userId !== req.user.id || existing.productId !== productId || existing.type !== type || !new Prisma.Decimal(existing.quantity).equals(quantity) || existing.note !== note) throw fail(409, 'Identificador de solicitud ya utilizado.');
    return res.json(existing);
  }
  const movement = await db.$transaction(async tx => {
    const result = await tx.product.updateMany({ where: { id: productId, active: true, ...(type === 'EXIT' ? { stock: { gte: quantity } } : {}) }, data: { stock: type === 'ENTRY' ? { increment: quantity } : { decrement: quantity } } });
    if (!result.count) throw fail(409, 'Producto inexistente, inactivo o con existencias insuficientes.');
    return tx.movement.create({ data: { requestId, productId, userId: req.user.id, type, quantity, note } });
  });
  res.status(201).json(movement);
});
router.get('/reports/summary', async (req, res) => {
  const products = await db.product.findMany({ where: { active: true }, include: { category: true } });
  const inventoryCost = products.reduce((sum, p) => sum.plus(p.stock.mul(p.cost)), new Prisma.Decimal(0));
  const potentialGrossProfit = products.reduce((sum, p) => sum.plus(p.stock.mul(p.price.minus(p.cost))), new Prisma.Decimal(0));
  res.json({ products: products.length, lowStock: products.filter(p => p.stock.lte(p.minimum)).length, inventoryCost: inventoryCost.toFixed(2), potentialGrossProfit: potentialGrossProfit.toFixed(2) });
});
module.exports = router;
