import JSZip from 'jszip'
import { normalizeLocalInvoice } from './local-invoice.js'

const LIMIT = 10 * 1024 * 1024
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})
function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8)
  return (value ^ 0xffffffff) | 0
}
const names = ['products', 'locations', 'categories', 'suppliers', 'movements', 'pending', 'counts', 'reviews', 'invoices']
const bad = () => { throw new Error('El archivo contiene datos inválidos o inconsistentes.') }
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647
const string = (s, max = 191, optional = false) => {
  if (optional && (s === null || s === undefined || s === '')) return null
  if (typeof s !== 'string' || !s.trim() || s.length > max) return bad()
  return s
}
const timestamp = (s, optional = false) => {
  if (optional && (s === null || s === undefined || s === '')) return null
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString() !== s) return bad()
  return s
}
const decimal = (value, digits = 11, places = 3) => {
  const text = String(value ?? '')
  if (!new RegExp(`^\\d{1,${digits}}(?:\\.\\d{1,${places}})?$`).test(text)) return bad()
  return text
}
const milli = value => { const [whole, fraction = ''] = decimal(value).split('.'); return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0')) }
const bool = value => typeof value === 'boolean' ? value : bad()
function recordsById(items) {
  const ids = new Set()
  for (const item of items) { if (!item || !positive(item.id) || ids.has(item.id)) bad(); ids.add(item.id) }
  return ids
}

// Devuelve únicamente campos de negocio; nunca incluye cuentas ni claves API.
export function validateLocalTransfer(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !data.records || typeof data.records !== 'object') bad()
  const records = data.records
  for (const name of names) if (!Array.isArray(records[name]) || records[name].length > 50000) bad()
  const ids = Object.fromEntries(['products', 'locations', 'categories', 'suppliers', 'counts', 'reviews', 'invoices'].map(name => [name, recordsById(records[name])]))
  const locations = records.locations.map(x => ({ id: x.id, name: string(x.name), active: bool(x.active), createdAt: timestamp(x.createdAt, true) }))
  const categories = records.categories.map(x => ({ id: x.id, name: string(x.name) }))
  const suppliers = records.suppliers.map(x => ({ id: x.id, name: string(x.name), contact: string(x.contact, 191, true), phone: string(x.phone, 60, true), email: string(x.email, 191, true), notes: string(x.notes, 5000, true), active: bool(x.active), createdAt: timestamp(x.createdAt, true) }))
  for (const list of [locations, categories]) if (new Set(list.map(x => x.name.toLocaleLowerCase())).size !== list.length) bad()
  const products = records.products.map(x => {
    if (!ids.categories.has(x.categoryId) || (x.supplierId != null && !ids.suppliers.has(x.supplierId)) || !Array.isArray(x.stocks)) bad()
    let total = 0n; const seen = new Set()
    const stocks = x.stocks.map(s => { if (!ids.locations.has(s.locationId) || seen.has(s.locationId) || (s.productId != null && s.productId !== x.id)) bad(); seen.add(s.locationId); total += milli(s.quantity); return { productId: x.id, locationId: s.locationId, quantity: decimal(s.quantity) } })
    if (total !== milli(x.stock)) bad()
    return { id: x.id, code: string(x.code, 100), name: string(x.name), unit: string(x.unit, 50), cost: decimal(x.cost, 12, 2), price: decimal(x.price, 12, 2), minimum: decimal(x.minimum), stock: decimal(x.stock), active: bool(x.active), categoryId: x.categoryId, supplierId: x.supplierId ?? null, createdAt: timestamp(x.createdAt, true), updatedAt: timestamp(x.updatedAt, true), stocks }
  })
  if (new Set(products.map(x => x.code.toLocaleLowerCase())).size !== products.length) bad()
  const references = x => { if (!ids.products.has(x.productId) || !ids.locations.has(x.locationId)) bad() }
  const movementIds = new Set()
  const movements = records.movements.map(x => {
    references(x); const requestId = string(x.requestId)
    if (movementIds.has(requestId) || !['ENTRY', 'EXIT'].includes(x.type) || milli(x.quantity) === 0n) bad()
    movementIds.add(requestId)
    return { ...(positive(x.id) ? { id: x.id } : {}), requestId, productId: x.productId, locationId: x.locationId, type: x.type, quantity: decimal(x.quantity), note: string(x.note, 500, true), createdAt: timestamp(x.createdAt) }
  })
  const pendingIds = new Set(), sequences = new Set()
  const pending = records.pending.map(x => {
    references(x)
    if (!movementIds.has(x.requestId) || pendingIds.has(x.requestId) || !positive(x.sequence) || sequences.has(x.sequence) || !['pending', 'rejected'].includes(x.status)) bad()
    const original = movements.find(m => m.requestId === x.requestId)
    if (original.productId !== x.productId || original.locationId !== x.locationId || original.type !== x.type || milli(original.quantity) !== milli(x.quantity)) bad()
    pendingIds.add(x.requestId); sequences.add(x.sequence)
    return { ...original, expectedQuantity: decimal(x.expectedQuantity), status: x.status, sequence: x.sequence, ...(x.status === 'rejected' ? { error: string(x.error, 500, true) } : {}) }
  })
  const counts = records.counts.map(x => {
    if (!Array.isArray(x.items) || x.items.length > 10000) bad()
    const seen = new Set()
    const items = x.items.map(item => { references(item); const key = `${item.productId}:${item.locationId}`; if (seen.has(key)) bad(); seen.add(key); return { productId: item.productId, locationId: item.locationId, quantity: decimal(item.quantity), productName: string(item.productName), productUnit: string(item.productUnit, 50), locationName: string(item.locationName) } })
    return { id: x.id, requestId: string(x.requestId, 191, true), createdAt: timestamp(x.createdAt), note: string(x.note, 500, true), items }
  })
  const countRequests = counts.filter(item => item.requestId).map(item => item.requestId)
  if (new Set(countRequests).size !== countRequests.length) bad()
  const reviews = records.reviews.map(x => { references(x); return { id: x.id, requestId: string(x.requestId), productId: x.productId, locationId: x.locationId, productName: string(x.productName), productUnit: string(x.productUnit, 50), locationName: string(x.locationName), quantity: decimal(x.quantity), systemQuantity: decimal(x.systemQuantity), previousQuantity: x.previousQuantity == null ? null : decimal(x.previousQuantity), previousAt: timestamp(x.previousAt, true), createdAt: timestamp(x.createdAt) } })
  const invoices = records.invoices.map(x => ({ ...normalizeLocalInvoice(x), id: x.id, createdAt: timestamp(x.createdAt) }))
  for (const list of [reviews, invoices]) if (new Set(list.map(x => x.requestId)).size !== list.length) bad()
  const invoiceKeys = invoices.filter(x => x.externalKey).map(x => x.externalKey)
  if (new Set(invoiceKeys).size !== invoiceKeys.length) bad()
  const flags = data.flags
  if (!flags || typeof flags.catalogsReady !== 'boolean' || typeof flags.historyReady !== 'boolean' || typeof flags.movementsReady !== 'boolean') bad()
  return { records: { products, locations, categories, suppliers, movements, pending, counts, reviews, invoices }, flags: { catalogsReady: flags.catalogsReady, historyReady: flags.historyReady, movementsReady: flags.movementsReady } }
}
export function localTransferData(local) {
  return validateLocalTransfer({ records: Object.fromEntries(names.map(name => [name, local[name]])), flags: { catalogsReady: local.catalogsReady, historyReady: local.historyReady, movementsReady: local.movementsReady } })
}
export async function createLocalTransfer(local) {
  const data = localTransferData(local)
  if (!data.flags.catalogsReady || !data.flags.historyReady || !data.flags.movementsReady) throw new Error('No se puede exportar una copia incompleta.')
  const json = JSON.stringify({ format: 'rag-local-transfer', version: 1, exportedAt: new Date().toISOString(), ...data })
  if (new TextEncoder().encode(json).length > LIMIT) throw new Error('Los datos exceden el límite de 10 MB para el ZIP.')
  const zip = new JSZip(); zip.file('datos.json', json)
  const result = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  if (result.length > LIMIT) throw new Error('El ZIP excede el límite de 10 MB.')
  return result
}
export async function readLocalTransfer(input) {
  if (!(input instanceof Uint8Array) && (!input || typeof input.arrayBuffer !== 'function' || (typeof input.size === 'number' && input.size > LIMIT))) throw new Error('Selecciona un ZIP de hasta 10 MB.')
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer())
  if (!bytes.length || bytes.length > LIMIT) throw new Error('Selecciona un ZIP de hasta 10 MB.')
  let zip
  try { zip = await JSZip.loadAsync(bytes) } catch { throw new Error('No se pudo leer el ZIP.') }
  const files = Object.values(zip.files), file = files[0]
  if (files.length !== 1 || file.dir || file.name !== 'datos.json' || file.unsafeOriginalName !== 'datos.json' || !Number.isSafeInteger(file._data?.uncompressedSize) || file._data.uncompressedSize > LIMIT) throw new Error('El ZIP no tiene un formato válido de Rancho Grande.')
  let raw
  try {
    const chunks = []; let length = 0
    await new Promise((resolve, reject) => {
      const stream = file.internalStream('uint8array')
      stream.on('data', chunk => { length += chunk.length; if (length > LIMIT) { stream.pause(); reject(new Error('Contenido demasiado grande.')); return } chunks.push(chunk) })
      stream.on('error', reject); stream.on('end', resolve); stream.resume()
    })
    const content = new Uint8Array(length); let offset = 0
    for (const chunk of chunks) { content.set(chunk, offset); offset += chunk.length }
    if (!Number.isInteger(file._data.crc32) || crc32(content) !== file._data.crc32) throw new Error('Verificación de integridad fallida.')
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content))
  } catch { throw new Error('El contenido del ZIP está dañado o supera el límite.') }
  if (raw?.format !== 'rag-local-transfer' || raw.version !== 1) throw new Error('El ZIP no es una versión compatible de Rancho Grande.')
  const exportedAt = timestamp(raw.exportedAt), data = validateLocalTransfer(raw)
  return { ...data, exportedAt, counts: Object.fromEntries(names.map(name => [name, data.records[name].length])) }
}
