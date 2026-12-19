import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { normalizeLocalInvoice } from '../src/local-invoice.js'

const invoice = { requestId: 'factura-1', kind: 'DRAFT', customerName: 'Usuario', currency: 'CRC', saleCondition: 'Contado', lines: [{ description: 'Abono', unit: 'saco', quantity: '1.005', unitPrice: '10.00', discount: '0.01', tax: '1.30' }] }
test('calcula los importes con precisión y redondeo comercial', () => {
  const result = normalizeLocalInvoice(invoice)
  assert.equal(result.subtotal, '10.04'); assert.equal(result.taxTotal, '1.30'); assert.equal(result.total, '11.34')
  assert.throws(() => normalizeLocalInvoice({ ...invoice, lines: [{ ...invoice.lines[0], discount: '20' }] }), /descuento/i)
  assert.throws(() => normalizeLocalInvoice({ ...invoice, kind: 'EXTERNAL_RECORDED' }), /requiere/)
})
test('guarda facturas locales sin duplicarlas y rechaza cambios en un reintento', async () => {
  const name = 'invoice-local-test'; let local = await openLocalInventory(name, indexedDB)
  await local.saveSnapshot({ ownerId: 'usuario', products: [], locations: [], categories: [], suppliers: [], counts: [], reviews: [], invoices: [] })
  const created = await local.saveInvoice('usuario', invoice)
  assert.equal((await local.saveInvoice('usuario', invoice)).id, created.id)
  await assert.rejects(local.saveInvoice('usuario', { ...invoice, customerName: 'Otra persona' }), /identificador/)
  local.close(); local = await openLocalInventory(name, indexedDB)
  const data = await local.read('usuario'); assert.equal(data.invoices.length, 1); assert.equal(data.invoices[0].total, '11.34'); assert.equal(data.dirty, true)
  local.close()
})
