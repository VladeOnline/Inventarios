import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { createLocalWorkbook } from '../src/local-reports.js'

test('instalación nueva funciona sin backend con productos, conteos, facturas y reportes', async () => {
  let local = await openLocalInventory('full-local-workflow', indexedDB)
  await local.initializeEmpty('andres'); await local.finishSetup('andres')
  const category = await local.saveCatalog('andres', 'categories', { name: 'Alimento' })
  const supplier = await local.saveCatalog('andres', 'suppliers', { name: 'Proveedor' })
  const location = await local.saveCatalog('andres', 'locations', { name: 'Casa' })
  const product = await local.saveProduct('andres', { code: 'A1', name: 'Alimento', unit: 'bolsa', categoryId: category.id, supplierId: supplier.id, cost: '1000', price: '2000', minimum: '2' })
  await local.registerMovement('andres', { requestId: 'entrada', productId: product.id, locationId: location.id, type: 'ENTRY', quantity: '5' })
  await local.saveObservation('andres', 'reviews', { requestId: 'revision', productId: product.id, locationId: location.id, quantity: '4' })
  await local.saveInvoice('andres', { requestId: 'factura', kind: 'DRAFT', customerName: 'Cliente', currency: 'CRC', saleCondition: 'Contado', lines: [{ description: 'Alimento', unit: 'bolsa', quantity: '1', unitPrice: '2000', discount: '0', tax: '0' }] })
  local.close(); local = await openLocalInventory('full-local-workflow', indexedDB)
  const saved = await local.read('andres')
  assert.equal(saved.products[0].stock, '5'); assert.equal(saved.reviews[0].systemQuantity, '5'); assert.equal(saved.invoices[0].total, '2000.00')
  assert.ok((await createLocalWorkbook(saved)).size > 0)
  local.close()
})
