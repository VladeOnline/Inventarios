// La contraseña nunca se guarda: se conserva únicamente un verificador con sal.
const ITERATIONS = 310000
const encoder = new TextEncoder()
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const fromHex = value => Uint8Array.from(value.match(/.{2}/g) || [], part => parseInt(part, 16))
const result = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
const complete = tx => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error || new Error('No se pudo guardar el acceso local.')) })

async function database(indexedDBImpl) {
  if (!indexedDBImpl) throw new Error('El almacenamiento local no está disponible.')
  const request = indexedDBImpl.open('rag-local-access', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('accounts', { keyPath: 'email' })
  return result(request)
}
async function derive(password, salt, cryptoImpl) {
  const key = await cryptoImpl.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await cryptoImpl.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256))
}
function valid(email, password) {
  return typeof email === 'string' && email.length <= 191 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && typeof password === 'string' && password.length > 0 && password.length <= 200
}
export async function rememberLocalAccess(user, password, indexedDBImpl = globalThis.indexedDB, cryptoImpl = globalThis.crypto) {
  const email = user?.email?.trim().toLowerCase()
  if (!valid(email, password) || !Number.isSafeInteger(user.id) || user.id <= 0 || !cryptoImpl?.subtle) throw new Error('No se pudo preparar el acceso local.')
  const salt = cryptoImpl.getRandomValues(new Uint8Array(16)), hash = await derive(password, salt, cryptoImpl)
  const db = await database(indexedDBImpl)
  try {
    const tx = db.transaction('accounts', 'readwrite'), finished = complete(tx)
    tx.objectStore('accounts').put({ email, user: { id: user.id, email }, salt: hex(salt), hash: hex(hash), iterations: ITERATIONS })
    await finished
  } finally { db.close() }
}
export async function verifyLocalAccess(emailInput, password, indexedDBImpl = globalThis.indexedDB, cryptoImpl = globalThis.crypto) {
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : ''
  if (!valid(email, password) || !cryptoImpl?.subtle) throw new Error('Credenciales locales inválidas.')
  const db = await database(indexedDBImpl); let account
  try { const tx = db.transaction('accounts', 'readonly'), finished = complete(tx); account = await result(tx.objectStore('accounts').get(email)); await finished } finally { db.close() }
  if (!account || account.iterations !== ITERATIONS || !/^[0-9a-f]{32}$/.test(account.salt) || !/^[0-9a-f]{64}$/.test(account.hash)) throw new Error('No hay acceso local preparado para esta cuenta.')
  const candidate = await derive(password, fromHex(account.salt), cryptoImpl), expected = fromHex(account.hash)
  let mismatch = 0; for (let i = 0; i < expected.length; i++) mismatch |= candidate[i] ^ expected[i]
  if (mismatch) throw new Error('Credenciales locales inválidas.')
  return account.user
}
