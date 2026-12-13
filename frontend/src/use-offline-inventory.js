import { useCallback, useEffect, useRef, useState } from 'react'
import { openLocalInventory } from './local-inventory.js'
import { createOfflineCoordinator } from './offline-coordinator.js'

const timeoutSignal = () => typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(10000) : undefined

export function useOfflineInventory(token, call) {
  const [state, setState] = useState({ token: '', phase: 'preparing', local: null, reason: '' })
  const [attempt, setAttempt] = useState(0)
  const controller = useRef(null)
  const refresh = useCallback(async (force = false) => {
    if (!controller.current) { setAttempt(value => value + 1); return }
    const current = controller.current
    const result = await current.coordinator.refresh(force === true)
    if (controller.current === current) setState({ ...result, token: current.token })
    return result
  }, [])
  const register = useCallback(async input => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    await current.coordinator.register(input)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local } : previous)
  }, [])
  const saveCatalog = useCallback(async (kind, input) => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    await current.coordinator.saveCatalog(kind, input)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local } : previous)
  }, [])
  const saveObservation = useCallback(async (kind, input) => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    const result = await current.coordinator.saveObservation(kind, input)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local } : previous)
    return result
  }, [])
  const saveProduct = useCallback(async input => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    const result = await current.coordinator.saveProduct(input)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local } : previous)
    return result
  }, [])
  const saveInvoice = useCallback(async input => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    const result = await current.coordinator.saveInvoice(input)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local } : previous)
    return result
  }, [])
  const hasTransferBackup = useCallback(async () => {
    const current = controller.current
    return current ? current.coordinator.hasBackup() : false
  }, [])
  const replaceTransfer = useCallback(async (transfer, expected, restore = false) => {
    const current = controller.current
    if (!current) throw new Error('La copia local todavía no está preparada.')
    if (restore) await current.coordinator.restoreTransferBackup(expected)
    else await current.coordinator.replaceFromTransfer(transfer, expected)
    const local = await current.coordinator.read()
    if (controller.current === current) setState(previous => previous.token === current.token ? { ...previous, local, phase: 'offline' } : previous)
  }, [])

  useEffect(() => {
    if (!token) return
    let stopped = false, database = null
    const start = async () => {
      let user = null, serverReachable = false
      try { user = JSON.parse(sessionStorage.getItem('rag_offline_user') || 'null') } catch { /* Se solicitará al servidor. */ }
      if (navigator.onLine && !token.startsWith('local:')) {
        try { user = await call('/auth/me', token, { signal: timeoutSignal() }); serverReachable = true; sessionStorage.setItem('rag_offline_user', JSON.stringify({ id: user.id, email: user.email })) }
        catch (error) { if (error.status === 401 && (!user?.id || !user?.email)) throw new Error('La sesión venció. Inicia sesión nuevamente con conexión.') }
      }
      if (!user?.id || !user?.email) throw new Error('Inicia sesión con conexión para preparar una copia local.')
      try { database = await openLocalInventory() }
      catch (error) { if (!serverReachable) throw error; if (!stopped) setState({ token, phase: 'server-only', local: null, reason: 'Este dispositivo no pudo preparar la copia local. Puedes seguir usando la aplicación conectada.' }); return }
      if (stopped) { database.close(); return }
      const ownerId = `${window.location.origin}|${user.id}|${user.email.toLowerCase()}`
      const coordinator = createOfflineCoordinator({
        local: database, ownerId, serverOwnerId: user.id, isOnline: () => navigator.onLine && !token.startsWith('local:'),
        getSnapshot: () => call('/offline/snapshot', token, { signal: timeoutSignal() }),
      })
      controller.current = { coordinator, database, token }
      await refresh()
    }
    const retry = () => { refresh().catch(error => { if (!stopped) setState({ token, phase: 'unavailable', local: null, reason: error.message }) }) }
    window.addEventListener('online', retry)
    window.addEventListener('offline', retry)
    start().catch(error => { if (!stopped) setState({ token, phase: 'unavailable', local: null, reason: error.message }) })
    return () => {
      stopped = true
      window.removeEventListener('online', retry); window.removeEventListener('offline', retry)
      if (controller.current?.database === database) controller.current = null
      database?.close()
    }
  }, [token, call, refresh, attempt])

  return { ...(state.token === token ? state : { phase: 'preparing', local: null, reason: '' }), refresh, register, saveCatalog, saveObservation, saveProduct, saveInvoice, hasTransferBackup, replaceTransfer }
}
