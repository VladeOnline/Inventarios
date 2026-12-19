import { test } from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { indexedDB } from 'fake-indexeddb'
import { rememberLocalAccess, verifyLocalAccess } from '../src/local-auth.js'

test('permite iniciar localmente solo con la contraseña previamente verificada', async () => {
  const user = { id: 7, email: 'usuario@example.test' }
  await rememberLocalAccess(user, 'correcta-123456', indexedDB, webcrypto)
  assert.deepEqual(await verifyLocalAccess('USUARIO@example.test', 'correcta-123456', indexedDB, webcrypto), user)
  await assert.rejects(verifyLocalAccess(user.email, 'incorrecta', indexedDB, webcrypto), /inválidas/)
  await assert.rejects(verifyLocalAccess('otra@example.test', 'correcta-123456', indexedDB, webcrypto), /no hay acceso/i)
  await rememberLocalAccess(user, 'otra-clave-123456', indexedDB, webcrypto)
  await assert.rejects(verifyLocalAccess(user.email, 'correcta-123456', indexedDB, webcrypto), /inválidas/)
  assert.deepEqual(await verifyLocalAccess(user.email, 'otra-clave-123456', indexedDB, webcrypto), user)
})
