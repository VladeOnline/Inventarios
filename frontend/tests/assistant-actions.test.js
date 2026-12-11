import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareAssistantAction } from '../src/assistant-actions.js'

const data = { locations: [{ id: 1, name: 'Casa', active: true }], categories: [{ id: 3, name: 'Alimentos' }], products: [{ id: 2, name: 'Alimento', code: 'A1', unit: 'bolsa', active: true, stocks: [{ locationId: 1, quantity: '5' }] }] }

test('prepara una bodega sin guardarla y rechaza duplicados', () => {
  assert.deepEqual(prepareAssistantAction({ tipo: 'crear_bodega', nombre: 'Orotina' }, data, '1').body, { name: 'Orotina' })
  assert.match(prepareAssistantAction({ tipo: 'crear_bodega', nombre: 'CASA' }, data, '1').error, /Ya existe/)
})
test('rechaza salidas insuficientes y conserva el identificador de reintento', () => {
  assert.match(prepareAssistantAction({ tipo: 'salida', producto: 'A1', ubicacion: 'Casa', cantidad: '6' }, data, 'id').error, /suficiente/)
  const action = prepareAssistantAction({ tipo: 'salida', producto: 'A1', ubicacion: 'Casa', cantidad: '1,5' }, data, 'id')
  assert.deepEqual(action.body, { type: 'EXIT', productId: 2, locationId: 1, quantity: '1.5', requestId: 'id' })
})
test('no inventa datos al crear un producto', () => {
  assert.match(prepareAssistantAction({ tipo: 'crear_producto', nombre: 'Nuevo' }, data, 'id').error, /código/)
  const action = prepareAssistantAction({ tipo: 'crear_producto', codigo: 'N1', nombre: 'Nuevo', presentacion: 'saco', categoria: 'Alimentos', costo: '100', precio: '120', minimo: '0' }, data, 'id')
  assert.equal(action.body.categoryId, 3)
  assert.equal(action.body.minimum, '0')
})
test('rechaza acciones desconocidas y coincidencias ambiguas', () => {
  assert.ok(prepareAssistantAction({ tipo: 'borrar_todo' }, data, 'id').error)
  const ambiguous = { ...data, products: [...data.products, { ...data.products[0], id: 8 }] }
  assert.ok(prepareAssistantAction({ tipo: 'entrada', producto: 'Alimento', ubicacion: 'Casa', cantidad: '1' }, ambiguous, 'id').error)
})
