const { test } = require('node:test');
const assert = require('node:assert/strict');
const { movementPeriod, matchProducts } = require('../src/local-assistant');

test('semana en hora de Costa Rica y mes con año explícito', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const week = movementPeriod('salidas de esta semana', now);
  assert.equal(week.start.toISOString(), '2026-12-07T06:00:00.000Z');
  assert.equal(week.end.toISOString(), '2026-12-11T06:00:00.000Z');
  const november = movementPeriod('movimientos en noviembre de 2025', now);
  assert.equal(november.start.toISOString(), '2025-11-01T06:00:00.000Z');
  assert.equal(november.end.toISOString(), '2025-12-01T06:00:00.000Z');
  assert.match(november.label, /2025/);
});

test('rangos incluyen todo el último día y rechazan fechas inválidas', () => {
  const period = movementPeriod('entradas del 01/12/2026 al 15/12/2026');
  assert.equal(period.end.toISOString(), '2026-12-16T06:00:00.000Z');
  assert.ok(movementPeriod('salidas del 31/02/2026 al 15/03/2026').error);
  assert.ok(movementPeriod('salidas del 15/12/2026 al 01/12/2026').error);
  assert.ok(movementPeriod('salidas entre fechas').error);
});

test('búsqueda reconoce acentos, códigos y coincidencias múltiples', () => {
  const products = [{ name: 'Fertilizante Líquido', code: 'ABC-123' }, { name: 'Fertilizante granulado', code: 'DEF-456' }, { name: 'Semillas', code: 'SEM' }];
  assert.equal(matchProducts('cuánto fertilizante tengo en Casa', products).length, 2);
  assert.equal(matchProducts('liquido', products)[0].code, 'ABC-123');
  assert.equal(matchProducts('ABC-123', products)[0].name, 'Fertilizante Líquido');
  assert.equal(matchProducts('producto inexistente', products).length, 0);
});
