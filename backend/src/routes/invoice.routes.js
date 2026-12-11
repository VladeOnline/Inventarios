const express = require('express');
const { createHash } = require('node:crypto');
const { Prisma } = require('@prisma/client');
const db = require('../db');
const router = express.Router();
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
function text(value, name, max, optional = false) {
  if (optional && (value == null || value === '')) return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw fail(400, `${name} invalido.`);
  return value.trim();
}
function number(value, name, integerDigits, decimals) {
  const raw = String(value ?? '');
  if (!new RegExp(`^\\d{1,${integerDigits}}(?:\\.\\d{1,${decimals}})?$`).test(raw)) throw fail(400, `${name} invalido.`);
  return new Prisma.Decimal(raw);
}
const money = (value, name) => number(value, name, 16, 2);
const limit = new Prisma.Decimal('9999999999999999.99');
function bounded(value) { if (value.gt(limit)) throw fail(400, 'El monto excede el limite permitido.'); return value; }
function normalize(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Se requiere un objeto JSON.');
  const kind = body.kind;
  if (!['DRAFT', 'EXTERNAL_RECORDED'].includes(kind)) throw fail(400, 'Tipo de registro invalido.');
  const requestId = text(body.requestId, 'Identificador de solicitud', 191);
  const externalNumber = text(body.externalNumber, 'Numero externo', 100, true);
  const externalKey = text(body.externalKey, 'Clave externa', 100, true);
  if (kind === 'DRAFT' && (externalNumber || externalKey)) throw fail(400, 'Los borradores no tienen identificadores fiscales.');
  if (kind === 'EXTERNAL_RECORDED' && (!externalNumber || !externalKey)) throw fail(400, 'La factura externa requiere numero y clave.');
  const rawDate = body.issuedAt;
  let issuedAt = null;
  if (rawDate != null && rawDate !== '') {
    if (typeof rawDate !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(rawDate)) throw fail(400, 'La fecha debe incluir hora y zona horaria.');
    const [year, month, day] = rawDate.slice(0, 10).split('-').map(Number);
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) throw fail(400, 'Fecha invalida.');
    issuedAt = new Date(rawDate);
    if (Number.isNaN(issuedAt.getTime())) throw fail(400, 'Fecha invalida.');
  }
  if (kind === 'EXTERNAL_RECORDED' && !issuedAt) throw fail(400, 'La factura externa requiere fecha de emision.');
  const currency = text(body.currency, 'Moneda', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw fail(400, 'La moneda debe tener tres letras.');
  const creditDays = body.creditDays == null || body.creditDays === '' ? null : Number(body.creditDays);
  if (creditDays !== null && (!Number.isSafeInteger(creditDays) || creditDays < 0 || creditDays > 3650)) throw fail(400, 'Plazo de credito invalido.');
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) throw fail(400, 'Incluya entre 1 y 100 lineas.');
  const lines = body.lines.map(line => {
    const quantity = number(line?.quantity, 'Cantidad', 11, 3);
    const unitPrice = number(line?.unitPrice, 'Precio unitario', 12, 2);
    const discount = money(line?.discount ?? '0', 'Descuento');
    const tax = money(line?.tax, 'Impuesto');
    if (quantity.lte(0)) throw fail(400, 'La cantidad debe ser mayor que cero.');
    const gross = bounded(quantity.mul(unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP));
    if (discount.gt(gross)) throw fail(400, 'El descuento no puede superar el importe de la linea.');
    const subtotal = gross.minus(discount);
    return { code: text(line?.code, 'Codigo', 100, true), description: text(line?.description, 'Descripcion', 191), unit: text(line?.unit, 'Unidad', 50), quantity, unitPrice, discount, tax, subtotal, total: bounded(subtotal.plus(tax)) };
  });
  const sum = field => bounded(lines.reduce((total, line) => total.plus(line[field]), new Prisma.Decimal(0)));
  const customerEmail = text(body.customerEmail, 'Correo del cliente', 191, true);
  if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) throw fail(400, 'Correo del cliente invalido.');
  return { requestId, kind, externalNumber, externalKey, issuedAt,
    customerName: text(body.customerName, 'Nombre del cliente', 191), customerIdentification: text(body.customerIdentification, 'Identificacion del cliente', 50, true),
    customerEmail, currency, saleCondition: text(body.saleCondition, 'Condicion de venta', 50),
    creditDays, paymentMethod: text(body.paymentMethod, 'Medio de pago', 100, true), notes: text(body.notes, 'Notas', 500, true),
    subtotal: sum('subtotal'), discountTotal: sum('discount'), taxTotal: sum('tax'), total: sum('total'), lines };
}
function signature(invoice) { return createHash('sha256').update(JSON.stringify(invoice)).digest('hex'); }
router.get('/', async (req, res) => {
  res.json(await db.invoice.findMany({ orderBy: { id: 'desc' }, take: 100, select: { id: true, kind: true, externalNumber: true, issuedAt: true, customerName: true, currency: true, total: true, createdAt: true } }));
});
router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw fail(400, 'Identificador invalido.');
  const invoice = await db.invoice.findUnique({ where: { id }, include: { lines: { orderBy: { id: 'asc' } } } });
  if (!invoice) throw fail(404, 'Registro no encontrado.');
  delete invoice.payloadHash;
  res.json(invoice);
});
router.post('/', async (req, res) => {
  const payload = normalize(req.body);
  const payloadHash = signature(payload);
  const existing = await db.invoice.findUnique({ where: { requestId: payload.requestId }, include: { lines: { orderBy: { id: 'asc' } } } });
  const replay = record => {
    if (record.payloadHash !== payloadHash) throw fail(409, 'Identificador de solicitud ya utilizado.');
    delete record.payloadHash;
    return res.status(200).json(record);
  };
  if (existing) return replay(existing);
  const { lines, ...data } = payload;
  try {
    const record = await db.invoice.create({ data: { ...data, payloadHash, lines: { create: lines } }, include: { lines: { orderBy: { id: 'asc' } } } });
    delete record.payloadHash;
    res.status(201).json(record);
  } catch (error) {
    if (error.code === 'P2002') {
      const found = await db.invoice.findUnique({ where: { requestId: payload.requestId }, include: { lines: { orderBy: { id: 'asc' } } } });
      if (found) return replay(found);
      throw fail(409, 'Ya existe un registro con esa clave externa.');
    }
    throw error;
  }
});
module.exports = router;
