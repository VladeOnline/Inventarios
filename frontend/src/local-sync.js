// Envía en orden y se detiene ante conflictos para no aplicar operaciones dependientes fuera de secuencia.
export async function syncLocalMovements(local, ownerId, send) {
  const state = await local.read(ownerId)
  const queue = state.pending.slice().sort((a, b) => a.sequence - b.sequence)
  let applied = 0
  for (const item of queue) {
    if (item.status === 'rejected') return { applied, conflict: item }
    const { requestId, productId, locationId, type, quantity, note, expectedQuantity, createdAt } = item
    if (typeof expectedQuantity !== 'string' || typeof createdAt !== 'string') throw new Error('Este movimiento es de una versión anterior y necesita revisión antes de sincronizar.')
    const response = await send({ movements: [{ requestId, productId, locationId, type, quantity, note, expectedQuantity, occurredAt: createdAt }] })
    if (!Array.isArray(response?.results) || response.results.length !== 1 || response.results[0].requestId !== requestId) throw new Error('Respuesta de sincronización inválida.')
    const result = response.results[0]
    await local.applySyncResult(ownerId, requestId, result)
    if (result.status === 'rejected') return { applied, conflict: result }
    applied++
  }
  return { applied, conflict: null }
}
