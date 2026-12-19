import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { createOfflineCoordinator } from '../src/offline-coordinator.js'

let serial = 0
const snapshot = { ownerId: 'usuario', categories: [{ id: 1, name: 'Semillas' }], suppliers: [{ id: 1, name: 'Proveedor', active: true }], locations: [{ id: 1, name: 'Casa', active: true }], products: [{ id: 1, code: 'MAIZ', name: 'Maíz', unit: 'saco', categoryId: 1, active: true, stock: '2', stocks: [{ locationId: 1, productId: 1, quantity: '2' }] }] }
async function open() { const local = await openLocalInventory(`catalog-${++serial}`, indexedDB); await local.saveSnapshot(snapshot); return local }

test('guarda y recupera categorías, proveedores y ubicaciones después de reabrir', async () => {
  const name = `catalog-reopen-${++serial}`
  let local = await openLocalInventory(name, indexedDB); await local.saveSnapshot(snapshot)
  await local.saveCatalog('usuario', 'categories', { name: 'Abonos' })
  const supplier = await local.saveCatalog('usuario', 'suppliers', { name: 'Agro', phone: '2222' })
  await local.saveCatalog('usuario', 'suppliers', { id: supplier.id, name: 'Agro nuevo' })
  await local.saveCatalog('usuario', 'locations', { name: 'Bodega' })
  local.close(); local = await openLocalInventory(name, indexedDB)
  const saved = await local.read('usuario')
  assert.equal(saved.categories.length, 2); assert.equal(saved.suppliers[1].name, 'Agro nuevo'); assert.equal(saved.locations.length, 2); assert.equal(saved.dirty, true)
  local.close()
})

test('protege existencias, nombres duplicados y datos de otra cuenta', async () => {
  const local = await open()
  await assert.rejects(local.saveCatalog('usuario', 'locations', { id: 1, active: false }), /existencias/)
  await assert.rejects(local.saveCatalog('usuario', 'categories', { name: 'semillas' }), /existe/)
  await assert.rejects(local.saveCatalog('otro', 'suppliers', { name: 'Ajeno' }), /cuenta/)
  assert.equal((await local.read('usuario')).locations[0].active, true)
  local.close()
})

test('una edición local no se sobrescribe ni consulta al reconectar', async () => {
  const local = await open(); await local.saveCatalog('usuario', 'categories', { name: 'Abonos' })
  let requests = 0
  const coordinator = createOfflineCoordinator({ local, ownerId: 'usuario', serverOwnerId: 1, isOnline: () => true, getSnapshot: async () => { requests++; return {} } })
  const result = await coordinator.refresh()
  assert.equal(result.phase, 'offline'); assert.equal(result.local.categories.length, 2); assert.equal(requests, 0)
  await assert.rejects(local.saveSnapshot(snapshot), /cambios locales/)
  local.close()
})

test('crea y edita productos localmente sin permitir ocultar existencias', async () => {
  const local = await open()
  const product = await local.saveProduct('usuario', { code: 'A-2', name: 'Abono', unit: 'saco', categoryId: 1, supplierId: null, minimum: '1,5', cost: '2000', price: '3000' })
  assert.equal(product.stock, '0'); assert.equal(product.minimum, '1.5')
  await local.registerMovement('usuario', { requestId: 'entrada', productId: product.id, locationId: 1, type: 'ENTRY', quantity: '2' })
  await assert.rejects(local.saveProduct('usuario', { id: product.id, active: false }), /existencias/)
  await assert.rejects(local.saveProduct('usuario', { id: product.id, unit: 'bolsa' }), /presentación/)
  await local.saveProduct('usuario', { id: product.id, price: '4000' })
  assert.equal((await local.read('usuario')).products.find(p => p.id === product.id).stock, '2')
  local.close()
})

test('conserva las existencias de una base local de la versión anterior', async () => {
  const name = `old-catalog-${++serial}`
  const request = indexedDB.open(name, 1)
  request.onupgradeneeded = () => { for (const store of ['metadata', 'products', 'locations', 'movements', 'outbox']) request.result.createObjectStore(store, { keyPath: store === 'metadata' ? 'key' : ['movements', 'outbox'].includes(store) ? 'requestId' : 'id' }) }
  const old = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  const tx = old.transaction(['metadata', 'products'], 'readwrite')
  tx.objectStore('metadata').put({ key: 'snapshot', ownerId: 'usuario' }); tx.objectStore('products').put(snapshot.products[0])
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error) }); old.close()
  const local = await openLocalInventory(name, indexedDB); const result = await local.read('usuario')
  assert.equal(result.products[0].stock, '2'); assert.equal(result.catalogsReady, false)
  await assert.rejects(local.saveCatalog('usuario', 'categories', { name: 'Abonos' }), /catálogos/)
  local.close()
})

test('prepara una instalación vacía sin sobrescribir datos existentes', async () => {
  const local = await openLocalInventory(`new-install-${++serial}`, indexedDB)
  await local.initializeEmpty('usuario'); await local.initializeEmpty('usuario')
  assert.equal((await local.read('usuario')).movementsReady, true)
  await local.finishSetup('usuario')
  await local.saveCatalog('usuario', 'categories', { name: 'Semillas' })
  await assert.rejects(local.initializeEmpty('usuario'), /ya hay datos/i)
  assert.equal((await local.read('usuario')).categories.length, 1)
  local.close()
})
