import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'

test('conteos y revisiones sobreviven al cierre sin modificar las existencias', async () => {
  const name = 'local-observations'
  let local = await openLocalInventory(name, indexedDB)
  await local.saveSnapshot({ ownerId: 'usuario', categories: [], suppliers: [], counts: [], reviews: [], invoices: [], locations: [{ id: 1, name: 'Casa', active: true }], products: [{ id: 1, name: 'Abono', unit: 'saco', active: true, stock: '5', stocks: [{ locationId: 1, quantity: '5' }] }] })
  const count = await local.saveObservation('usuario', 'counts', { requestId: 'conteo', items: [{ productId: 1, locationId: 1, quantity: '4' }] })
  assert.equal((await local.saveObservation('usuario', 'counts', { requestId: 'conteo', items: [{ productId: 1, locationId: 1, quantity: '4.000' }] })).id, count.id)
  await assert.rejects(local.saveObservation('usuario', 'counts', { requestId: 'conteo', items: [{ productId: 1, locationId: 1, quantity: '3' }] }), /identificador/)
  const review = await local.saveObservation('usuario', 'reviews', { requestId: 'revision', productId: 1, locationId: 1, quantity: '3' })
  assert.equal(review.systemQuantity, '5'); assert.equal(review.previousQuantity, '4')
  local.close(); local = await openLocalInventory(name, indexedDB)
  const saved = await local.read('usuario')
  assert.equal(saved.products[0].stock, '5'); assert.equal(saved.counts.length, 1); assert.equal(saved.reviews.length, 1); assert.equal(saved.dirty, true)
  local.close()
})

test('rechaza conteos incompletos y no guarda cambios parciales', async () => {
  const local = await openLocalInventory('incomplete-observations', indexedDB)
  await local.saveSnapshot({ ownerId: 'usuario', categories: [], suppliers: [], counts: [], reviews: [], invoices: [], locations: [{ id: 1, name: 'Casa', active: true }, { id: 2, name: 'Bodega', active: true }], products: [{ id: 1, name: 'Abono', unit: 'saco', active: true, stock: '0', stocks: [] }] })
  await assert.rejects(local.saveObservation('usuario', 'counts', { requestId: 'incompleto', items: [{ productId: 1, locationId: 1, quantity: '0' }] }), /cada producto/)
  assert.equal((await local.read('usuario')).counts.length, 0)
  local.close()
})
