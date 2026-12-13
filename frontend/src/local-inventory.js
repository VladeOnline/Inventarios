import { normalizeLocalInvoice } from './local-invoice.js'
import { validateLocalTransfer } from './local-transfer.js'

// Inventario local de la sesión: las operaciones y su cola se guardan juntas.
const DB_VERSION = 3
const MAX_MILLI = 99999999999999n // DECIMAL(14,3)
const STORES = ['metadata', 'products', 'locations', 'movements', 'outbox', 'categories', 'suppliers', 'counts', 'reviews', 'invoices']

function requestResult(request) {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
}
function done(transaction) {
  return new Promise((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error || new Error('No se pudo guardar la operación local.')); transaction.onerror = () => {} })
}
function quantity(value, allowZero = true) {
  const text = String(value ?? '').replace(',', '.')
  if (!/^\d{1,11}(?:\.\d{1,3})?$/.test(text)) throw new Error('Cantidad inválida.')
  const [integer, fraction = ''] = text.split('.')
  const result = BigInt(integer) * 1000n + BigInt(fraction.padEnd(3, '0'))
  if ((!allowZero && result === 0n) || result > MAX_MILLI) throw new Error('Cantidad fuera del rango permitido.')
  return result
}
function formatQuantity(value) {
  const integer = value / 1000n, fraction = String(value % 1000n).padStart(3, '0').replace(/0+$/, '')
  return fraction ? `${integer}.${fraction}` : String(integer)
}
function positiveId(value) { return Number.isSafeInteger(value) && value > 0 }
function validOwner(value) { return positiveId(value) || (typeof value === 'string' && value.length > 0 && value.length <= 500) }
function ensureOwner(meta, ownerId) {
  if (!meta || meta.ownerId !== ownerId) throw new Error('No hay datos locales para esta cuenta.')
}

export async function openLocalInventory(name = 'rag-local-inventory', indexedDBImpl = globalThis.indexedDB) {
  if (!indexedDBImpl) throw new Error('Este dispositivo no permite guardar datos locales.')
  const request = indexedDBImpl.open(name, DB_VERSION)
  request.onupgradeneeded = () => {
    const db = request.result
    for (const name of STORES) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: ['movements', 'outbox'].includes(name) ? 'requestId' : name === 'metadata' ? 'key' : 'id' })
    }
  }
  const db = await requestResult(request)
  db.onversionchange = () => db.close()
  return {
    close: () => db.close(),
    async initializeEmpty(ownerId) {
      if (!validOwner(ownerId)) throw new Error('Cuenta local inválida.')
      const tx = db.transaction(STORES, 'readwrite'), finished = done(tx)
      try {
        const [meta, ...counts] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), ...STORES.filter(name => name !== 'metadata').map(name => requestResult(tx.objectStore(name).count()))])
        if (counts.some(count => count > 0) || (meta && (!meta.setupIncomplete || meta.ownerId !== ownerId))) throw new Error('Ya hay datos locales. No se puede crear una instalación vacía encima.')
        tx.objectStore('metadata').put({ key: 'snapshot', ownerId, updatedAt: new Date().toISOString(), nextSequence: 1, catalogsReady: true, historyReady: true, movementsReady: true, setupIncomplete: true })
        await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async finishSetup(ownerId) {
      const tx = db.transaction('metadata', 'readwrite'), finished = done(tx)
      try {
        const meta = await requestResult(tx.objectStore('metadata').get('snapshot')); ensureOwner(meta, ownerId)
        if (!meta.setupIncomplete) throw new Error('La instalación local ya fue configurada.')
        tx.objectStore('metadata').put({ ...meta, setupIncomplete: false }); await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async saveSnapshot({ ownerId, products, locations, categories, suppliers, counts, reviews, invoices, movements }) {
      if (!validOwner(ownerId) || !Array.isArray(products) || !Array.isArray(locations)) throw new Error('Datos locales inválidos.')
      const locationIds = new Set()
      for (const location of locations) {
        if (!positiveId(location.id) || locationIds.has(location.id) || typeof location.active !== 'boolean') throw new Error('Ubicaciones inválidas.')
        locationIds.add(location.id)
      }
      const productIds = new Set()
      for (const product of products) {
        if (!positiveId(product.id) || productIds.has(product.id) || typeof product.active !== 'boolean' || !Array.isArray(product.stocks)) throw new Error('Productos inválidos.')
        productIds.add(product.id)
        const seen = new Set(); let total = 0n
        for (const stock of product.stocks) {
          if (!locationIds.has(stock.locationId) || seen.has(stock.locationId)) throw new Error('Existencias por ubicación inválidas.')
          seen.add(stock.locationId); total += quantity(stock.quantity)
        }
        if (total > MAX_MILLI || total !== quantity(product.stock)) throw new Error('Las existencias no coinciden con el total.')
      }
      const tx = db.transaction(STORES, 'readwrite'), finished = done(tx)
      try {
        const existing = await requestResult(tx.objectStore('metadata').get('snapshot'))
        const pending = await requestResult(tx.objectStore('outbox').count())
        if (existing && existing.ownerId !== ownerId) throw new Error('Los datos locales pertenecen a otra cuenta.')
        if (pending) throw new Error('Hay movimientos pendientes; no se pueden reemplazar los datos locales.')
        if (existing?.dirty) throw new Error('Hay cambios locales; no se pueden reemplazar los datos.')
        for (const name of ['products', 'locations', 'movements']) tx.objectStore(name).clear()
        for (const product of products) tx.objectStore('products').put(product)
        for (const location of locations) tx.objectStore('locations').put(location)
        if (movements !== undefined) {
          if (!Array.isArray(movements) || movements.some(item => typeof item.requestId !== 'string' || !item.requestId || !productIds.has(item.productId) || !locationIds.has(item.locationId))) throw new Error('Historial de movimientos inválido.')
          const movementIds = new Set(movements.map(item => item.requestId))
          if (movementIds.size !== movements.length) throw new Error('Hay movimientos duplicados en el historial.')
          for (const movement of movements) tx.objectStore('movements').put(movement)
        }
        for (const [name, values] of [['categories', categories], ['suppliers', suppliers], ['counts', counts], ['reviews', reviews], ['invoices', invoices]]) {
          if (values !== undefined) {
            if (!Array.isArray(values) || values.some(item => !positiveId(item.id))) throw new Error('Catálogo local inválido.')
            tx.objectStore(name).clear()
            for (const item of values) tx.objectStore(name).put(item)
          }
        }
        tx.objectStore('metadata').put({ key: 'snapshot', ownerId, updatedAt: new Date().toISOString(), nextSequence: 1, catalogsReady: Array.isArray(categories) && Array.isArray(suppliers), historyReady: Array.isArray(counts) && Array.isArray(reviews) && Array.isArray(invoices), movementsReady: Array.isArray(movements) })
        await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async read(ownerId) {
      const tx = db.transaction(STORES, 'readonly'), finished = done(tx)
      const [meta, products, locations, movements, pending, categories, suppliers, counts, reviews, invoices] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('products').getAll()), requestResult(tx.objectStore('locations').getAll()), requestResult(tx.objectStore('movements').getAll()), requestResult(tx.objectStore('outbox').getAll()), requestResult(tx.objectStore('categories').getAll()), requestResult(tx.objectStore('suppliers').getAll()), requestResult(tx.objectStore('counts').getAll()), requestResult(tx.objectStore('reviews').getAll()), requestResult(tx.objectStore('invoices').getAll())])
      await finished; ensureOwner(meta, ownerId)
      return { products, locations, movements, pending, categories, suppliers, counts, reviews, invoices, dirty: !!meta.dirty, catalogsReady: !!meta.catalogsReady, historyReady: !!meta.historyReady, movementsReady: !!meta.movementsReady, updatedAt: meta.updatedAt }
    },
    async hasBackup(ownerId) {
      const tx = db.transaction('metadata', 'readonly'), finished = done(tx)
      const [meta, backup] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('metadata').get('transfer-backup'))])
      await finished; ensureOwner(meta, ownerId); return !!backup && backup.ownerId === ownerId
    },
    async replaceFromTransfer(ownerId, transfer, expectedCurrent) {
      const checked = validateLocalTransfer(transfer)
      if (!checked.flags.catalogsReady || !checked.flags.historyReady || !checked.flags.movementsReady) throw new Error('No se puede cargar una copia incompleta.')
      const tx = db.transaction(STORES, 'readwrite'), finished = done(tx)
      try {
        const storeNames = STORES.filter(name => name !== 'metadata')
        const [meta, ...values] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), ...storeNames.map(name => requestResult(tx.objectStore(name).getAll()))])
        ensureOwner(meta, ownerId)
        const existing = Object.fromEntries(storeNames.map((name, index) => [name, values[index]]))
        const current = { products: existing.products, locations: existing.locations, movements: existing.movements, pending: existing.outbox, categories: existing.categories, suppliers: existing.suppliers, counts: existing.counts, reviews: existing.reviews, invoices: existing.invoices, dirty: !!meta.dirty, catalogsReady: !!meta.catalogsReady, historyReady: !!meta.historyReady, movementsReady: !!meta.movementsReady, updatedAt: meta.updatedAt }
        if (JSON.stringify(current) !== expectedCurrent) throw new Error('Los datos del dispositivo cambiaron. Revisa de nuevo el archivo antes de cargarlo.')
        tx.objectStore('metadata').put({ key: 'transfer-backup', ownerId, snapshot: meta, stores: existing })
        for (const name of storeNames) {
          const store = tx.objectStore(name); store.clear()
          const records = checked.records[name === 'outbox' ? 'pending' : name]
          for (const record of records) store.put(record)
        }
        const nextSequence = checked.records.pending.reduce((max, item) => Math.max(max, item.sequence), 0) + 1
        tx.objectStore('metadata').put({ key: 'snapshot', ownerId, updatedAt: new Date().toISOString(), nextSequence, dirty: true, ...checked.flags })
        await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async restoreTransferBackup(ownerId, expectedCurrent) {
      const tx = db.transaction(STORES, 'readwrite'), finished = done(tx)
      try {
        const storeNames = STORES.filter(name => name !== 'metadata')
        const [meta, backup, ...values] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('metadata').get('transfer-backup')), ...storeNames.map(name => requestResult(tx.objectStore(name).getAll()))])
        ensureOwner(meta, ownerId)
        if (!backup || backup.ownerId !== ownerId) throw new Error('No hay una copia anterior para restaurar.')
        const existing = Object.fromEntries(storeNames.map((name, index) => [name, values[index]]))
        const current = { products: existing.products, locations: existing.locations, movements: existing.movements, pending: existing.outbox, categories: existing.categories, suppliers: existing.suppliers, counts: existing.counts, reviews: existing.reviews, invoices: existing.invoices, dirty: !!meta.dirty, catalogsReady: !!meta.catalogsReady, historyReady: !!meta.historyReady, movementsReady: !!meta.movementsReady, updatedAt: meta.updatedAt }
        if (JSON.stringify(current) !== expectedCurrent) throw new Error('Los datos del dispositivo cambiaron. Revisa de nuevo antes de restaurar.')
        for (const name of storeNames) { const store = tx.objectStore(name); store.clear(); for (const record of backup.stores[name]) store.put(record) }
        tx.objectStore('metadata').put({ ...backup.snapshot, ownerId, dirty: true })
        tx.objectStore('metadata').put({ key: 'transfer-backup', ownerId, snapshot: meta, stores: existing })
        await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async saveCatalog(ownerId, kind, input) {
      if (!['categories', 'suppliers', 'locations'].includes(kind) || !input || typeof input !== 'object') throw new Error('Catálogo inválido.')
      const tx = db.transaction(['metadata', 'products', kind], 'readwrite'), finished = done(tx)
      try {
        const store = tx.objectStore(kind)
        const [meta, records, products] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(store.getAll()), requestResult(tx.objectStore('products').getAll())])
        ensureOwner(meta, ownerId)
        if (!meta.catalogsReady) throw new Error('La copia local no contiene todos los catálogos. Actualiza la aplicación conectada antes de editarlos.')
        const existing = input.id == null ? null : records.find(item => item.id === input.id)
        if (input.id != null && !existing) throw new Error('Registro no encontrado.')
        const next = { ...(existing || {}) }
        const fields = kind === 'suppliers' ? ['name', 'contact', 'phone', 'email', 'notes', 'active'] : kind === 'locations' ? ['name', 'active'] : ['name']
        if (Object.keys(input).some(key => key !== 'id' && !fields.includes(key))) throw new Error('Campo inválido.')
        for (const field of fields) if (Object.hasOwn(input, field)) {
          const value = input[field]
          if (field === 'active') { if (typeof value !== 'boolean') throw new Error('Estado inválido.'); next.active = value; continue }
          const max = field === 'notes' ? 5000 : field === 'phone' ? 60 : 191
          if (value == null || value === '') { if (field === 'name') throw new Error('El nombre es obligatorio.'); next[field] = null; continue }
          if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error('Datos del catálogo inválidos.')
          next[field] = value.trim()
        }
        if (!next.name) throw new Error('El nombre es obligatorio.')
        if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) throw new Error('Correo inválido.')
        if (kind !== 'suppliers' && records.some(item => item.id !== next.id && item.name.toLocaleLowerCase() === next.name.toLocaleLowerCase())) throw new Error('Ya existe un registro con ese nombre.')
        if (kind === 'locations' && next.active === false && products.some(product => product.stocks.some(stock => stock.locationId === next.id && quantity(stock.quantity) > 0n))) throw new Error('La ubicación tiene existencias; no se puede desactivar.')
        if (!existing) {
          next.id = Math.max(0, ...records.map(item => item.id)) + 1
          if (!positiveId(next.id) || next.id > 2147483647) throw new Error('No se pueden crear más registros.')
          if (kind !== 'categories') { next.active = true; next.createdAt = new Date().toISOString() }
          if (kind === 'suppliers') for (const field of ['contact', 'phone', 'email', 'notes']) next[field] ??= null
        }
        store.put(next)
        tx.objectStore('metadata').put({ ...meta, dirty: true })
        await finished
        return next
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async saveObservation(ownerId, kind, input) {
      if (!['counts', 'reviews'].includes(kind) || !input || typeof input.requestId !== 'string' || !input.requestId.trim() || input.requestId.length > 191) throw new Error('Solicitud inválida.')
      const tx = db.transaction(['metadata', 'products', 'locations', 'counts', 'reviews'], 'readwrite'), finished = done(tx)
      try {
        const [meta, allProducts, allLocations, counts, reviews] = await Promise.all(['metadata', 'products', 'locations', 'counts', 'reviews'].map(name => requestResult(name === 'metadata' ? tx.objectStore(name).get('snapshot') : tx.objectStore(name).getAll())))
        ensureOwner(meta, ownerId)
        if (!meta.historyReady) throw new Error('La copia local no incluye el historial completo.')
        const products = allProducts.filter(item => item.active), locations = allLocations.filter(item => item.active)
        const source = kind === 'counts' ? input.items : [input]
        if (!Array.isArray(source) || !source.length || source.length > 10000 || (kind === 'counts' && source.length !== products.length * locations.length)) throw new Error('Incluye una cantidad para cada producto y ubicación activos.')
        const seen = new Set()
        const items = source.map(item => {
          const product = products.find(p => p.id === item.productId), location = locations.find(l => l.id === item.locationId)
          const key = `${item.productId}:${item.locationId}`
          if (!product || !location || seen.has(key)) throw new Error('Producto o ubicación inexistente, inactivo o duplicado.')
          seen.add(key)
          return { productId: product.id, locationId: location.id, quantity: formatQuantity(quantity(item.quantity)), productName: product.name, productUnit: product.unit, locationName: location.name }
        })
        const list = kind === 'counts' ? counts : reviews
        if (kind === 'counts' && input.note != null && (typeof input.note !== 'string' || input.note.length > 500)) throw new Error('Nota inválida.')
        const previousRequest = list.find(item => item.requestId === input.requestId)
        if (previousRequest) {
          const original = kind === 'counts' ? previousRequest.items : [previousRequest]
          if ((kind === 'counts' && previousRequest.note !== (input.note?.trim() || null)) || original.length !== items.length || items.some(item => !original.some(old => old.productId === item.productId && old.locationId === item.locationId && quantity(old.quantity) === quantity(item.quantity)))) throw new Error('El identificador ya se usó para otra operación.')
          await finished; return previousRequest
        }
        const id = Math.max(0, ...list.map(item => item.id)) + 1
        if (!positiveId(id) || id > 2147483647) throw new Error('No se pueden crear más registros.')
        let record
        if (kind === 'counts') {
          record = { id, requestId: input.requestId, note: input.note?.trim() || null, createdAt: new Date().toISOString(), items }
        } else {
          const item = items[0], product = products.find(p => p.id === item.productId)
          const earlier = [...reviews.filter(r => r.productId === item.productId && r.locationId === item.locationId).map(r => ({ quantity: r.quantity, createdAt: r.createdAt })), ...counts.flatMap(c => c.items.filter(i => i.productId === item.productId && i.locationId === item.locationId).map(i => ({ quantity: i.quantity, createdAt: c.createdAt })))].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
          record = { id, requestId: input.requestId, ...item, systemQuantity: product.stocks.find(s => s.locationId === item.locationId)?.quantity ?? '0', previousQuantity: earlier?.quantity ?? null, previousAt: earlier?.createdAt ?? null, createdAt: new Date().toISOString() }
        }
        tx.objectStore(kind).add(record); tx.objectStore('metadata').put({ ...meta, dirty: true })
        await finished; return record
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async saveProduct(ownerId, input) {
      if (!input || typeof input !== 'object') throw new Error('Producto inválido.')
      const tx = db.transaction(['metadata', 'products', 'categories', 'suppliers'], 'readwrite'), finished = done(tx)
      try {
        const [meta, products, categories, suppliers] = await Promise.all(['metadata', 'products', 'categories', 'suppliers'].map(name => requestResult(name === 'metadata' ? tx.objectStore(name).get('snapshot') : tx.objectStore(name).getAll())))
        ensureOwner(meta, ownerId)
        if (!meta.catalogsReady) throw new Error('La copia local no contiene los catálogos completos.')
        const previous = input.id == null ? null : products.find(p => p.id === input.id)
        if (input.id != null && !previous) throw new Error('Producto no encontrado.')
        const allowed = ['id', 'code', 'name', 'unit', 'categoryId', 'supplierId', 'minimum', 'cost', 'price', 'active']
        if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Campo de producto inválido.')
        const product = { ...(previous || {}), ...input }
        for (const [field, max] of [['code', 100], ['name', 191], ['unit', 50]]) {
          if (typeof product[field] !== 'string' || !product[field].trim() || product[field].trim().length > max) throw new Error('Código, nombre o presentación inválidos.')
          product[field] = product[field].trim()
        }
        if (products.some(p => p.id !== product.id && p.code.toLocaleLowerCase() === product.code.toLocaleLowerCase())) throw new Error('Ya existe un producto con ese código.')
        if (!categories.some(c => c.id === product.categoryId)) throw new Error('Categoría inexistente.')
        if (product.supplierId != null && !suppliers.some(s => s.id === product.supplierId && (s.active || s.id === previous?.supplierId))) throw new Error('Proveedor inexistente o inactivo.')
        product.minimum = formatQuantity(quantity(product.minimum ?? '0'))
        for (const field of ['cost', 'price']) if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(String(product[field] ?? '0'))) throw new Error('Costo o precio inválido.')
        if (product.active !== undefined && typeof product.active !== 'boolean') throw new Error('Estado inválido.')
        if (previous && product.active === false && quantity(previous.stock) > 0n) throw new Error('El producto tiene existencias y no se puede desactivar.')
        if (previous && product.unit !== previous.unit) throw new Error('La presentación no se puede cambiar para conservar el historial.')
        if (!previous) {
          product.id = Math.max(0, ...products.map(p => p.id)) + 1
          if (!positiveId(product.id) || product.id > 2147483647) throw new Error('No se pueden crear más productos.')
          product.active = true; product.stock = '0'; product.stocks = []; product.createdAt = new Date().toISOString()
        }
        product.cost = String(product.cost ?? '0'); product.price = String(product.price ?? '0'); product.supplierId ??= null
        product.category = categories.find(c => c.id === product.categoryId); product.supplier = suppliers.find(s => s.id === product.supplierId) || null; product.updatedAt = new Date().toISOString()
        tx.objectStore('products').put(product); tx.objectStore('metadata').put({ ...meta, dirty: true })
        await finished; return product
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async saveInvoice(ownerId, input) {
      const payload = normalizeLocalInvoice(input)
      const tx = db.transaction(['metadata', 'invoices'], 'readwrite'), finished = done(tx)
      try {
        const [meta, invoices] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('invoices').getAll())])
        ensureOwner(meta, ownerId)
        if (!meta.historyReady) throw new Error('La copia local no incluye el historial completo de facturas.')
        const previous = invoices.find(invoice => invoice.requestId === payload.requestId)
        if (previous) {
          if (JSON.stringify(normalizeLocalInvoice(previous)) !== JSON.stringify(payload)) throw new Error('El identificador ya se usó para otra factura.')
          await finished; return previous
        }
        if (payload.externalKey && invoices.some(invoice => invoice.externalKey === payload.externalKey)) throw new Error('Ya existe una factura con esa clave externa.')
        const id = Math.max(0, ...invoices.map(invoice => invoice.id)) + 1
        if (!positiveId(id) || id > 2147483647) throw new Error('No se pueden crear más facturas.')
        const invoice = { ...payload, id, createdAt: new Date().toISOString() }
        tx.objectStore('invoices').add(invoice); tx.objectStore('metadata').put({ ...meta, dirty: true })
        await finished; return invoice
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async registerMovement(ownerId, input) {
      const { requestId, productId, locationId, type } = input || {}
      const note = typeof input?.note === 'string' ? input.note.trim() : ''
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 191 || !positiveId(productId) || !positiveId(locationId) || !['ENTRY', 'EXIT'].includes(type) || note.length > 500) throw new Error('Movimiento inválido.')
      const change = quantity(input.quantity, false), normalized = formatQuantity(change)
      const tx = db.transaction(STORES, 'readwrite'), finished = done(tx)
      try {
        const [meta, previous, product, location, outbox] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('movements').get(requestId)), requestResult(tx.objectStore('products').get(productId)), requestResult(tx.objectStore('locations').get(locationId)), requestResult(tx.objectStore('outbox').getAll())])
        ensureOwner(meta, ownerId)
        if (previous) {
          if (previous.productId !== productId || previous.locationId !== locationId || previous.type !== type || previous.quantity !== normalized || previous.note !== (note || null)) throw new Error('El identificador ya se usó para otro movimiento.')
          await finished; return { movement: previous, replayed: true }
        }
        if (outbox.some(item => item.status === 'rejected')) throw new Error('Hay un movimiento que necesita revisión antes de registrar otros.')
        if (!product?.active || !location?.active) throw new Error('Producto o ubicación inexistente o inactiva.')
        const stock = product.stocks.find(item => item.locationId === locationId)
        const current = quantity(stock?.quantity ?? '0'), total = quantity(product.stock)
        if (type === 'EXIT' && current < change) throw new Error('Existencias insuficientes en esta ubicación.')
        const next = type === 'ENTRY' ? current + change : current - change
        const nextTotal = type === 'ENTRY' ? total + change : total - change
        if (next > MAX_MILLI || nextTotal < 0n || nextTotal > MAX_MILLI) throw new Error('La existencia supera el rango permitido.')
        const updatedStocks = product.stocks.filter(item => item.locationId !== locationId).concat({ ...(stock || {}), productId, locationId, quantity: formatQuantity(next) })
        const movement = { requestId, productId, locationId, type, quantity: normalized, note: note || null, createdAt: new Date().toISOString() }
        tx.objectStore('products').put({ ...product, stock: formatQuantity(nextTotal), stocks: updatedStocks })
        tx.objectStore('movements').add(movement)
        tx.objectStore('outbox').add({ ...movement, expectedQuantity: formatQuantity(current), status: 'pending', sequence: meta.nextSequence })
        tx.objectStore('metadata').put({ ...meta, nextSequence: meta.nextSequence + 1 })
        await finished; return { movement, replayed: false }
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
    async applySyncResult(ownerId, requestId, result) {
      if (!result || result.requestId !== requestId || !['applied', 'already_applied', 'rejected'].includes(result.status)) throw new Error('Respuesta de sincronización inválida.')
      const tx = db.transaction(['metadata', 'outbox'], 'readwrite'), finished = done(tx)
      try {
        const [meta, pending] = await Promise.all([requestResult(tx.objectStore('metadata').get('snapshot')), requestResult(tx.objectStore('outbox').get(requestId))])
        ensureOwner(meta, ownerId)
        if (pending?.status === 'pending') {
          if (result.status === 'rejected') tx.objectStore('outbox').put({ ...pending, status: 'rejected', error: typeof result.message === 'string' ? result.message.slice(0, 500) : 'Requiere revisión.' })
          else tx.objectStore('outbox').delete(requestId)
        }
        await finished
      } catch (error) { try { tx.abort() } catch { /* Ya terminó. */ } await finished.catch(() => {}); throw error }
    },
  }
}
