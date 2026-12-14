import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { createInvoiceCopyPdf, createLocalCsv, createLocalPdf, createLocalWorkbook } from '../src/local-reports.js'
import { normalizeLocalInvoice } from '../src/local-invoice.js'

const data = { products: [{ id: 1, code: '=A', name: 'Abono', unit: 'saco', active: true, minimum: '2', stock: '3', cost: '10', price: '15', stocks: [{ locationId: 1, quantity: '3' }] }], locations: [{ id: 1, name: 'Casa', active: true }], suppliers: [], categories: [], movements: [], counts: [], reviews: [], invoices: [] }
test('genera CSV, PDF y Excel con los datos del dispositivo', async () => {
  const csv = await createLocalCsv(data).text(); assert.match(csv, /"'=A"/); assert.match(csv, /Abono/)
  const pdf = Buffer.from(await (await createLocalPdf(data)).arrayBuffer()); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const xlsx = Buffer.from(await (await createLocalWorkbook(data)).arrayBuffer())
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(xlsx)
  assert.equal(workbook.getWorksheet('Inventario').getCell('B3').value, 'Abono')
  assert.ok(workbook.getWorksheet('Movimientos')); assert.ok(workbook.getWorksheet('Facturas'))
})

test('la copia interna en PDF incluye las líneas y los importes guardados', async () => {
  const record = { ...normalizeLocalInvoice({ requestId: 'prueba', kind: 'DRAFT', customerName: 'Cliente Prueba', currency: 'CRC', saleCondition: 'Contado', lines: [{ description: 'Manguera especial', unit: 'unidad', quantity: '2', unitPrice: '1000', discount: '100', tax: '50' }] }), id: 7, createdAt: '2026-12-14T15:00:00.000Z' }
  const pdf = Buffer.from(await (await createInvoiceCopyPdf(record)).arrayBuffer())
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const text = pdf.toString('latin1')
  for (const part of ['Cliente Prueba', 'Manguera especial', '1900.00', '100.00', '50.00', '1950.00', 'Copia para control interno']) assert.ok(text.includes(part), `Falta ${part}`)
})
