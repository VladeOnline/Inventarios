import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMovementSeries } from '../src/movement-chart.js'

test('cuenta movimientos por día de Costa Rica, no cantidades ni días fuera del período', () => {
  const movements = [
    { type: 'ENTRY', quantity: '100', createdAt: '2026-12-10T05:59:00.000Z' },
    { type: 'EXIT', quantity: '4', createdAt: '2026-12-10T06:00:00.000Z' },
    { type: 'ENTRY', quantity: '2', createdAt: '2026-12-10T14:00:00.000Z' },
    { type: 'ENTRY', quantity: '1', createdAt: '2026-12-07T12:00:00.000Z' },
  ]
  const result = buildMovementSeries(movements, 2, new Date('2026-12-10T18:00:00.000Z'))
  assert.deepEqual(result.map(({ key, entries, exits }) => ({ key, entries, exits })), [
    { key: '2026-12-09', entries: 1, exits: 0 },
    { key: '2026-12-10', entries: 1, exits: 1 },
  ])
})

test('regresa días vacíos incluso al cambiar de año', () => {
  const result = buildMovementSeries([], 2, new Date('2027-01-01T07:00:00.000Z'))
  assert.deepEqual(result.map(day => day.key), ['2026-12-31', '2027-01-01'])
  assert.equal(result.reduce((sum, day) => sum + day.entries + day.exits, 0), 0)
})
