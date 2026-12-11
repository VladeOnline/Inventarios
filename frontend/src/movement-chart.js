// MySQL stores timestamps in UTC; Rancho Grande uses Costa Rica's UTC-6 time.
export function buildMovementSeries(movements, days, now = new Date()) {
  const localNow = new Date(now.getTime() - 6 * 60 * 60 * 1000)
  const today = Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate())
  const keyFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica', year: 'numeric', month: '2-digit', day: '2-digit' })
  const dayFormatter = new Intl.DateTimeFormat('es-CR', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(today - (days - i - 1) * 86400000)
    return { key: day.toISOString().slice(0, 10), label: dayFormatter.format(day), entries: 0, exits: 0 }
  })
  const byDay = new Map(series.map(item => [item.key, item]))
  movements.forEach(movement => {
    const parts = Object.fromEntries(keyFormatter.formatToParts(new Date(movement.createdAt)).map(part => [part.type, part.value]))
    const item = byDay.get(`${parts.year}-${parts.month}-${parts.day}`)
    if (item && movement.type === 'ENTRY') item.entries++
    if (item && movement.type === 'EXIT') item.exits++
  })
  return series
}
