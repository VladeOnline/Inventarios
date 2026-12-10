import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareCount } from '../src/inventory-count.js'

const products = Array.from({ length: 22 }, (_, i) => ({ id: i + 1, code: `COD-${i + 1}`, name: i === 10 ? 'Fertilizante limón' : `Producto ${i + 1}`, unit: 'saco' }))
const locations = [{ id: 1, name: 'Casa' }, { id: 2, name: 'Orotina' }, { id: 3, name: 'Cooparroz' }]

test('recoge las cantidades de todos los productos al cambiar la selección', () => {
  const values = Object.fromEntries(products.flatMap(p => locations.map(l => [`${p.id}:${l.id}`, l.id === 1 ? '1,5' : '0'])))
  const result = prepareCount(products, locations, values)
  assert.equal(result.complete, 66)
  assert.equal(result.total, 66)
  assert.equal(result.firstError, null)
  assert.equal(result.items.length, 66)
  assert.deepEqual(result.items.find(item => item.productId === 22 && item.locationId === 1), { productId: 22, locationId: 1, quantity: '1.5' })
})
test('detecta cantidades faltantes e inválidas sin inventar ceros', () => {
  let result = prepareCount(products.slice(0, 1), locations, { '1:1': '0', '1:2': '2' })
  assert.equal(result.complete, 2)
  assert.equal(result.firstError.location.name, 'Cooparroz')
  assert.match(result.firstError.message, /incluso si es cero/)
  result = prepareCount(products.slice(0, 1), locations, { '1:1': '0', '1:2': '1,2345', '1:3': '0' })
  assert.equal(result.firstError.location.name, 'Orotina')
  assert.match(result.firstError.message, /válida/)
})
