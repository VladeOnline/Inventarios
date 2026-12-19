import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { indexedDB } from 'fake-indexeddb'
import { openLocalInventory } from '../src/local-inventory.js'
import { createLocalTransfer, readLocalTransfer } from '../src/local-transfer.js'

let serial = 0
async function device() { const local = await openLocalInventory(`transfer-device-${++serial}`, indexedDB); await local.initializeEmpty('usuario'); await local.finishSetup('usuario'); return local }
async function populate(local) {
  const category = await local.saveCatalog('usuario', 'categories', { name: 'Alimentos' })
  const supplier = await local.saveCatalog('usuario', 'suppliers', { name: 'Cooperativa' })
  const location = await local.saveCatalog('usuario', 'locations', { name: 'Casa' })
  const product = await local.saveProduct('usuario', { code: 'S1', name: 'Alimento', unit: 'saco', categoryId: category.id, supplierId: supplier.id, cost: '10', price: '20', minimum: '2' })
  await local.registerMovement('usuario', { requestId: 'entrada', productId: product.id, locationId: location.id, type: 'ENTRY', quantity: '5' })
  await local.saveObservation('usuario', 'reviews', { requestId: 'revision', productId: product.id, locationId: location.id, quantity: '4' })
  await local.saveObservation('usuario', 'counts', { requestId: 'conteo', items: [{ productId: product.id, locationId: location.id, quantity: '4' }] })
  await local.saveInvoice('usuario', { requestId: 'factura', kind: 'DRAFT', customerName: 'Cliente', currency: 'CRC', saleCondition: 'Contado', lines: [{ description: 'Saco', unit: 'saco', quantity: '1', unitPrice: '20', discount: '0', tax: '0' }] })
}
test('traspasa todo sin Internet y permite restaurar la copia anterior', async () => {
  const origin = await device(), target = await device(); await populate(origin)
  await target.saveCatalog('usuario', 'categories', { name: 'Anterior' })
  const zip = await createLocalTransfer(await origin.read('usuario'))
  const contents = await (await JSZip.loadAsync(zip)).file('datos.json').async('string')
  assert.doesNotMatch(contents, /ownerId|password|userId|GEMINI_API_KEY/)
  const preview = await readLocalTransfer(zip)
  assert.equal(preview.counts.products, 1); assert.equal(preview.counts.invoices, 1); assert.equal(preview.counts.pending, 1)
  const before = JSON.stringify(await target.read('usuario'))
  await target.replaceFromTransfer('usuario', preview, before)
  let loaded = await target.read('usuario')
  assert.equal(loaded.products[0].stock, '5'); assert.equal(loaded.reviews.length, 1); assert.equal(loaded.counts.length, 1); assert.equal(loaded.invoices[0].total, '20.00')
  assert.equal(await target.hasBackup('usuario'), true)
  await target.restoreTransferBackup('usuario', JSON.stringify(loaded))
  loaded = await target.read('usuario'); assert.equal(loaded.categories[0].name, 'Anterior'); assert.equal(loaded.products.length, 0)
  await target.restoreTransferBackup('usuario', JSON.stringify(loaded))
  assert.equal((await target.read('usuario')).products[0].stock, '5')
  origin.close(); target.close()
})
test('rechaza una revisión desactualizada sin reemplazar la información', async () => {
  const origin = await device(), target = await device(); await populate(origin)
  const preview = await readLocalTransfer(await createLocalTransfer(await origin.read('usuario')))
  const old = JSON.stringify(await target.read('usuario'))
  await target.saveCatalog('usuario', 'categories', { name: 'Cambió después' })
  await assert.rejects(target.replaceFromTransfer('usuario', preview, old), /cambiaron/)
  assert.equal((await target.read('usuario')).categories[0].name, 'Cambió después'); assert.equal(await target.hasBackup('usuario'), false)
  origin.close(); target.close()
})
test('rechaza ZIP ajenos, rutas manipuladas y existencias inconsistentes', async () => {
  await assert.rejects(readLocalTransfer(new Uint8Array([1, 2, 3])), /ZIP/)
  const zip = new JSZip(); zip.file('../datos.json', '{}')
  await assert.rejects(readLocalTransfer(await zip.generateAsync({ type: 'uint8array' })), /formato/)
  const damaged = new JSZip(); damaged.file('datos.json', '{"format":"rag-local-transfer"}')
  const damagedBytes = await damaged.generateAsync({ type: 'uint8array', compression: 'STORE' })
  const marker = new TextEncoder().encode('rag-local-transfer')
  for (let i = 0; i < damagedBytes.length - marker.length; i++) {
    if (marker.every((byte, offset) => damagedBytes[i + offset] === byte)) { damagedBytes[i] = 'x'.charCodeAt(0); break }
  }
  await assert.rejects(readLocalTransfer(damagedBytes), /dañado/)
  const origin = await device(); await populate(origin)
  const data = await origin.read('usuario'); data.products[0].stock = '100'
  await assert.rejects(createLocalTransfer(data), /inconsistentes/)
  origin.close()
})
