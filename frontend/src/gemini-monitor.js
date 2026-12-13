// Evita que una comprobación anterior reactive Gemini después de perder la conexión.
export function createGeminiMonitor({ isOnline, probe, onStatus, onChecking, onAvailable }) {
  let generation = 0
  let stopped = false
  async function check() {
    const current = ++generation
    if (!isOnline()) { onChecking(false); onStatus('offline'); return }
    onChecking(true)
    onStatus('checking')
    try {
      const result = await probe()
      if (stopped || current !== generation) return
      const status = result.available ? 'connected' : result.reason === 'not_configured' ? 'not_configured' : 'unavailable'
      onStatus(status)
      if (status === 'connected') onAvailable()
    } catch {
      if (stopped || current !== generation) return
      onStatus(isOnline() ? 'unavailable' : 'offline')
    } finally {
      if (!stopped && current === generation) onChecking(false)
    }
  }
  function offline() { generation++; onChecking(false); onStatus('offline') }
  function stop() { stopped = true; generation++ }
  return { check, offline, stop }
}
