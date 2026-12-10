import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeQuantity, quantityError } from '../src/quantity.js'

test('acepta coma o punto sin convertir mediante números de coma flotante', () => {
  for (const input of ['5', '5,5', '5.5', '0,001', '0.001', '00000000001,250']) assert.equal(quantityError(input), '')
  assert.equal(normalizeQuantity('5,5'), '5.5')
  assert.equal(normalizeQuantity('5.5'), '5.5')
  assert.equal(normalizeQuantity('0,001'), '0.001')
})

test('rechaza cifras ambiguas, negativas, excesivas y movimientos en cero', () => {
  for (const input of ['1,234.5', '1.234,5', '1,', '1,2345', '-1', '1 000', '123456789012']) assert.notEqual(quantityError(input), '')
  assert.notEqual(quantityError('0,000', true), '')
  assert.equal(quantityError('0,001', true), '')
  assert.equal(quantityError('0', false), '')
})
