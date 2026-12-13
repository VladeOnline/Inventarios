import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { createLocalCsv, createLocalPdf, createLocalWorkbook } from '../src/local-reports.js'

const data = { products: [{ id: 1, code: '=A', name: 'Abono', unit: 'saco', active: true, minimum: '2', stock: '3', cost: '10', price: '15', stocks: [{ locationId: 1, quantity: '3' }] }], locations: [{ id: 1, name: 'Casa', active: true }], suppliers: [], categories: [], movements: [], counts: [], reviews: [], invoices: [] }
test('genera CSV, PDF y Excel con los datos del dispositivo', async () => {
  const csv = await createLocalCsv(data).text(); assert.match(csv, /"'=A"/); assert.match(csv, /Abono/)
  const pdf = Buffer.from(await (await createLocalPdf(data)).arrayBuffer()); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const xlsx = Buffer.from(await (await createLocalWorkbook(data)).arrayBuffer())
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(xlsx)
  assert.equal(workbook.getWorksheet('Inventario').getCell('B3').value, 'Abono')
  assert.ok(workbook.getWorksheet('Movimientos')); assert.ok(workbook.getWorksheet('Facturas'))
})
