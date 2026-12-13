import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askLocalGemini, probeLocalGemini } from '../src/local-gemini.js'

test('comprueba la conexión sin colocar la clave en la URL', async () => {
  let seen
  const result = await probeLocalGemini('clave-prueba-12345', async (url, options) => { seen = { url, options }; return { ok: true } })
  assert.equal(result.available, true); assert.doesNotMatch(seen.url, /clave-prueba/); assert.equal(seen.options.headers['x-goog-api-key'], 'clave-prueba-12345')
})
test('comparte inventario solo cuando se proporciona y devuelve propuestas sin ejecutarlas', async () => {
  let body
  const response = await askLocalGemini('clave-prueba-12345', 'Crea una bodega Casa', { request: async (_url, options) => { body = JSON.parse(options.body); return { ok: true, json: async () => ({ steps: [{ type: 'function_call', name: 'proponer_accion', arguments: { tipo: 'crear_bodega', nombre: 'Casa' } }] }) } } })
  assert.equal(response.proposal.tipo, 'crear_bodega'); assert.equal(Object.hasOwn(JSON.parse(body.input), 'inventario'), false)
  await assert.rejects(askLocalGemini('clave-prueba-12345', 'Hola', { request: async () => ({ ok: false, status: 429 }) }), /límite/)
})
