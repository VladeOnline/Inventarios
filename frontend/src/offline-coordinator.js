// Nunca se reemplaza una copia con operaciones pendientes o rechazadas.
export function createOfflineCoordinator({ local, ownerId, serverOwnerId, isOnline, getSnapshot }) {
  let inFlight = null
  async function reconcile() {
    let cached = null
    let verifiedServer = false
    try { cached = await local.read(ownerId) } catch (error) {
      if (!error.message.includes('No hay datos locales para esta cuenta')) throw error
    }
    // La conexión a Internet no autoriza enviar ni reemplazar cambios locales.
    if (cached?.pending.length || cached?.dirty || (cached?.catalogsReady && cached?.historyReady && cached?.movementsReady)) return { phase: cached.pending.some(item => item.status === 'rejected') ? 'conflict' : 'offline', local: cached, reason: 'Los datos permanecen en este dispositivo; no se envían automáticamente.' }
    if (!isOnline()) return { phase: cached ? 'offline' : 'unavailable', local: cached, reason: 'Sin conexión en este dispositivo.' }
    try {
      let snapshot = await getSnapshot()
      if (snapshot.protocol !== 1 || snapshot.ownerId !== serverOwnerId) throw new Error('El servidor no corresponde a esta cuenta o necesita actualizarse para preparar la copia local.')
      verifiedServer = true
      await local.saveSnapshot({ ownerId, products: snapshot.products, locations: snapshot.locations, categories: snapshot.categories, suppliers: snapshot.suppliers, counts: snapshot.counts, reviews: snapshot.reviews, invoices: snapshot.invoices, movements: snapshot.movements })
      cached = await local.read(ownerId)
      return { phase: 'offline', local: cached, reason: 'Trabajando con los datos de este dispositivo.' }
    } catch (error) {
      const current = await local.read(ownerId).catch(() => cached)
      const phase = current?.pending.some(item => item.status === 'rejected') ? 'conflict' : current ? 'offline' : error.status === 404 || verifiedServer ? 'server-only' : 'unavailable'
      return { phase, local: current, reason: error.status === 401 ? 'La sesión venció. Vuelve a iniciar sesión con conexión.' : error.status === 404 ? 'Reinicia el servidor actualizado para habilitar la copia sin conexión.' : verifiedServer && !current ? 'No se pudo guardar una copia local. Puedes seguir usando la aplicación con el servidor conectado.' : error.message || 'No se pudo conectar con el servidor.' }
    }
  }
  return {
    async refresh(force = false) {
      if (force && inFlight) await inFlight
      if (!inFlight) inFlight = reconcile().finally(() => { inFlight = null })
      return inFlight
    },
    async register(input) { return local.registerMovement(ownerId, input) },
    async saveCatalog(kind, input) { return local.saveCatalog(ownerId, kind, input) },
    async saveObservation(kind, input) { return local.saveObservation(ownerId, kind, input) },
    async saveProduct(input) { return local.saveProduct(ownerId, input) },
    async saveInvoice(input) { return local.saveInvoice(ownerId, input) },
    async hasBackup() { return local.hasBackup(ownerId) },
    async replaceFromTransfer(transfer, expected) { return local.replaceFromTransfer(ownerId, transfer, expected) },
    async restoreTransferBackup(expected) { return local.restoreTransferBackup(ownerId, expected) },
    read: () => local.read(ownerId),
  }
}
