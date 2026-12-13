import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { syncLocalMovements } from '../src/local-sync.js'

let serial = 0
async function setup() {
  const local = await openLocalInventory(`inventory-test-${++serial}`, indexedDB)
  await local.saveSnapshot({ ownerId: 1, locations: [{ id: 2, name: 'Casa', active: true }, { id: 3, name: 'Orotina', active: true }], products: [{ id: 5, name: 'Alimento', active: true, stock: '10.25', stocks: [{ productId: 5, locationId: 2, quantity: '10.25' }] }] })
  return local
}

test('guarda entradas y salidas exactas y conserva los cambios tras reabrir', async () => {
  const name = `inventory-persistence-${++serial}`
  let local = await openLocalInventory(name, indexedDB)
  await local.saveSnapshot({ ownerId: 1, locations: [{ id: 2, active: true }], products: [{ id: 5, active: true, stock: '10.25', stocks: [{ locationId: 2, quantity: '10.25' }] }] })
  await local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 2, type: 'EXIT', quantity: '0,125' })
  local.close(); local = await openLocalInventory(name, indexedDB)
  const state = await local.read(1)
  assert.equal(state.products[0].stock, '10.125')
  assert.equal(state.pending[0].quantity, '0.125')
  local.close()
})

test('rechaza una salida mayor a lo disponible sin guardar cambios', async () => {
  const local = await setup()
  await assert.rejects(local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 3, type: 'EXIT', quantity: '1' }), /insuficientes/)
  const state = await local.read(1)
  assert.equal(state.products[0].stock, '10.25'); assert.equal(state.pending.length, 0)
  local.close()
})

test('no duplica un reintento y rechaza identificadores reutilizados', async () => {
  const local = await setup(), input = { requestId: 'a', productId: 5, locationId: 2, type: 'EXIT', quantity: '2' }
  await local.registerMovement(1, input)
  assert.equal((await local.registerMovement(1, input)).replayed, true)
  await assert.rejects(local.registerMovement(1, { ...input, quantity: '3' }), /identificador/)
  const state = await local.read(1)
  assert.equal(state.products[0].stock, '8.25'); assert.equal(state.pending.length, 1)
  local.close()
})

test('dos salidas simultáneas no pueden dejar existencias negativas', async () => {
  const local = await setup()
  const outcomes = await Promise.allSettled(['a', 'b'].map(requestId => local.registerMovement(1, { requestId, productId: 5, locationId: 2, type: 'EXIT', quantity: '8' })))
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
  const state = await local.read(1)
  assert.equal(state.products[0].stock, '2.25'); assert.equal(state.pending.length, 1)
  local.close()
})

test('protege datos pendientes y evita mezclar cuentas en el almacenamiento', async () => {
  const local = await setup()
  await assert.rejects(local.read(2), /otra cuenta|esta cuenta/)
  await local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 2, type: 'ENTRY', quantity: '1' })
  await assert.rejects(local.saveSnapshot({ ownerId: 1, products: [], locations: [] }), /pendientes/)
  assert.equal((await local.read(1)).products[0].stock, '11.25')
  local.close()
})

test('sincroniza en orden, reconoce reintentos y conserva los rechazos', async () => {
  const local = await setup()
  await local.registerMovement(1, { requestId: 'z', productId: 5, locationId: 2, type: 'ENTRY', quantity: '1' })
  await local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 2, type: 'EXIT', quantity: '2' })
  await local.registerMovement(1, { requestId: 'b', productId: 5, locationId: 2, type: 'ENTRY', quantity: '3' })
  const sent = []
  const result = await syncLocalMovements(local, 1, async ({ movements }) => {
    const id = movements[0].requestId; sent.push(id)
    return { results: [{ requestId: id, status: id === 'z' ? 'already_applied' : 'rejected', message: 'Revisar existencias' }] }
  })
  assert.deepEqual(sent, ['z', 'a']); assert.equal(result.applied, 1)
  const state = await local.read(1)
  assert.equal(state.pending.find(item => item.requestId === 'a').status, 'rejected')
  assert.equal(state.pending.find(item => item.requestId === 'b').status, 'pending')
  let called = false
  await syncLocalMovements(local, 1, async () => { called = true })
  assert.equal(called, false)
  local.close()
})

test('una desconexión o respuesta incompleta conserva la cola de cambios', async () => {
  const local = await setup()
  await local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 2, type: 'ENTRY', quantity: '1' })
  await assert.rejects(syncLocalMovements(local, 1, async () => { throw new Error('Sin conexión') }), /Sin conexión/)
  await assert.rejects(syncLocalMovements(local, 1, async () => ({ results: [] })), /inválida/)
  assert.equal((await local.read(1)).pending.length, 1)
  local.close()
})

test('conserva precisión hasta el límite y rechaza un desbordamiento', async () => {
  const local = await openLocalInventory(`inventory-limit-${++serial}`, indexedDB)
  await local.saveSnapshot({ ownerId: 1, locations: [{ id: 2, active: true }], products: [{ id: 5, active: true, stock: '99999999999.998', stocks: [{ locationId: 2, quantity: '99999999999.998' }] }] })
  await local.registerMovement(1, { requestId: 'a', productId: 5, locationId: 2, type: 'ENTRY', quantity: '0.001' })
  await assert.rejects(local.registerMovement(1, { requestId: 'b', productId: 5, locationId: 2, type: 'ENTRY', quantity: '0.001' }), /rango/)
  const state = await local.read(1)
  assert.equal(state.products[0].stock, '99999999999.999'); assert.equal(state.pending.length, 1)
  local.close()
})
