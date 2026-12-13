import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGeminiMonitor } from '../src/gemini-monitor.js'

test('activa Gemini solo después de comprobar que responde', async () => {
  const statuses = [], checking = []; let activations = 0
  const monitor = createGeminiMonitor({ isOnline: () => true, probe: async () => ({ available: true }), onStatus: value => statuses.push(value), onChecking: value => checking.push(value), onAvailable: () => activations++ })
  await monitor.check()
  assert.deepEqual(statuses, ['checking', 'connected'])
  assert.deepEqual(checking, [true, false])
  assert.equal(activations, 1)
})

test('distingue la falta de clave y la falta de conexión', async () => {
  let online = true, status = '', activations = 0
  const monitor = createGeminiMonitor({ isOnline: () => online, probe: async () => ({ available: false, reason: 'not_configured' }), onStatus: value => { status = value }, onChecking: () => {}, onAvailable: () => activations++ })
  await monitor.check(); assert.equal(status, 'not_configured')
  online = false; await monitor.check(); assert.equal(status, 'offline')
  assert.equal(activations, 0)
})

test('ignora una respuesta anterior después de desconectarse o salir', async () => {
  let resolveProbe, status = '', activations = 0
  const monitor = createGeminiMonitor({ isOnline: () => true, probe: () => new Promise(resolve => { resolveProbe = resolve }), onStatus: value => { status = value }, onChecking: () => {}, onAvailable: () => activations++ })
  const pending = monitor.check(); monitor.offline(); resolveProbe({ available: true }); await pending
  assert.equal(status, 'offline'); assert.equal(activations, 0)
  const another = monitor.check(); monitor.stop(); resolveProbe({ available: true }); await another
  assert.equal(activations, 0)
})
