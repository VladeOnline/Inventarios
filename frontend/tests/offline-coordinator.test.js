import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { createOfflineCoordinator } from '../src/offline-coordinator.js'

test('al recuperar Internet conserva los movimientos y nunca los envía ni reemplaza', async () => {
  const local = await openLocalInventory('manual-transfer-test', indexedDB)
  let online = true, snapshots = 0, sends = 0
  const coordinator = createOfflineCoordinator({
    local, ownerId: 'usuario', serverOwnerId: 1, isOnline: () => online,
    getSnapshot: async () => { snapshots++; return { protocol: 1, ownerId: 1, locations: [{ id: 2, name: 'Casa', active: true }], products: [{ id: 1, name: 'Saco', active: true, stock: '10', stocks: [{ productId: 1, locationId: 2, quantity: '10' }] }] } },
    send: async () => { sends++ },
  })
  assert.equal((await coordinator.refresh()).phase, 'offline')
  online = false
  await coordinator.register({ requestId: 'r1', productId: 1, locationId: 2, type: 'EXIT', quantity: '2' })
  assert.equal((await coordinator.refresh()).local.products[0].stock, '8')
  online = true
  const result = await coordinator.refresh()
  assert.equal(result.phase, 'offline')
  assert.equal(result.local.products[0].stock, '8')
  assert.equal(result.local.pending.length, 1)
  assert.equal(snapshots, 1)
  assert.equal(sends, 0)
  local.close()
})

test('una copia local completa es la fuente de datos aunque haya conexión', async () => {
  const local = await openLocalInventory('independent-device-test', indexedDB)
  const snapshot = { ownerId: 'usuario', products: [{ id: 1, name: 'Saco', active: true, stock: '2', stocks: [{ productId: 1, locationId: 2, quantity: '2' }] }], locations: [{ id: 2, name: 'Casa', active: true }], categories: [], suppliers: [], counts: [], reviews: [], invoices: [], movements: [{ id: 1, requestId: 'previo', productId: 1, locationId: 2, type: 'ENTRY', quantity: '2', createdAt: '2026-01-01T00:00:00.000Z' }] }
  await local.saveSnapshot(snapshot)
  let reads = 0
  const coordinator = createOfflineCoordinator({ local, ownerId: 'usuario', serverOwnerId: 1, isOnline: () => true, getSnapshot: async () => { reads++; throw new Error('No se debe consultar') } })
  const state = await coordinator.refresh()
  assert.equal(state.phase, 'offline'); assert.equal(state.local.movements[0].requestId, 'previo'); assert.equal(reads, 0)
  local.close()
})
