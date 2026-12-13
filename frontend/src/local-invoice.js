// Importes enteros: milésimas para cantidades y centavos para dinero.
const MAX_MONEY = 999999999999999999n
function text(value, label, max, optional = false) {
  if (optional && (value == null || value === '')) return null
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(`${label} inválido.`)
  return value.trim()
}
function scaled(value, label, digits, places) {
  const raw = String(value ?? '')
  if (!new RegExp(`^\\d{1,${digits}}(?:\\.\\d{1,${places}})?$`).test(raw)) throw new Error(`${label} inválido.`)
  const [whole, fraction = ''] = raw.split('.')
  return BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0'))
}
function format(value, places) {
  const divisor = 10n ** BigInt(places)
  return `${value / divisor}.${String(value % divisor).padStart(places, '0')}`
}
function bounded(value) { if (value > MAX_MONEY) throw new Error('El monto excede el límite permitido.'); return value }

export function normalizeLocalInvoice(body) {
  if (!body || !['DRAFT', 'EXTERNAL_RECORDED'].includes(body.kind)) throw new Error('Tipo de factura inválido.')
  const requestId = text(body.requestId, 'Identificador', 191)
  const externalNumber = text(body.externalNumber, 'Número externo', 100, true), externalKey = text(body.externalKey, 'Clave externa', 100, true)
  if (body.kind === 'DRAFT' && (externalNumber || externalKey)) throw new Error('El borrador no puede tener identificadores externos.')
  if (body.kind === 'EXTERNAL_RECORDED' && (!externalNumber || !externalKey || !body.issuedAt)) throw new Error('La factura externa requiere número, clave y fecha.')
  let issuedAt = null
  if (body.issuedAt) {
    if (typeof body.issuedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(body.issuedAt) || Number.isNaN(Date.parse(body.issuedAt))) throw new Error('Fecha inválida.')
    const [year, month, day] = body.issuedAt.slice(0, 10).split('-').map(Number)
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) throw new Error('Fecha inválida.')
    issuedAt = new Date(body.issuedAt).toISOString()
  }
  const currency = text(body.currency, 'Moneda', 3).toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('La moneda debe tener tres letras.')
  const creditDays = body.creditDays == null || body.creditDays === '' ? null : Number(body.creditDays)
  if (creditDays !== null && (!Number.isSafeInteger(creditDays) || creditDays < 0 || creditDays > 3650)) throw new Error('Plazo de crédito inválido.')
  const customerEmail = text(body.customerEmail, 'Correo', 191, true)
  if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) throw new Error('Correo inválido.')
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) throw new Error('Incluye entre 1 y 100 líneas.')
  const sums = { subtotal: 0n, discountTotal: 0n, taxTotal: 0n, total: 0n }
  const lines = body.lines.map(line => {
    const quantity = scaled(line.quantity, 'Cantidad', 11, 3), price = scaled(line.unitPrice, 'Precio', 12, 2)
    const discount = scaled(line.discount ?? '0', 'Descuento', 16, 2), tax = scaled(line.tax, 'Impuesto', 16, 2)
    if (!quantity) throw new Error('La cantidad debe ser mayor que cero.')
    const gross = bounded((quantity * price + 500n) / 1000n)
    if (discount > gross) throw new Error('El descuento no puede superar el importe de la línea.')
    const subtotal = gross - discount, total = bounded(subtotal + tax)
    sums.subtotal = bounded(sums.subtotal + subtotal); sums.discountTotal = bounded(sums.discountTotal + discount); sums.taxTotal = bounded(sums.taxTotal + tax); sums.total = bounded(sums.total + total)
    return { code: text(line.code, 'Código', 100, true), description: text(line.description, 'Descripción', 191), unit: text(line.unit, 'Presentación', 50), quantity: format(quantity, 3), unitPrice: format(price, 2), discount: format(discount, 2), tax: format(tax, 2), subtotal: format(subtotal, 2), total: format(total, 2) }
  })
  return { requestId, kind: body.kind, externalNumber, externalKey, issuedAt, customerName: text(body.customerName, 'Cliente', 191), customerIdentification: text(body.customerIdentification, 'Identificación', 50, true), customerEmail, currency, saleCondition: text(body.saleCondition, 'Condición de venta', 50), creditDays, paymentMethod: text(body.paymentMethod, 'Medio de pago', 100, true), notes: text(body.notes, 'Notas', 500, true), ...Object.fromEntries(Object.entries(sums).map(([key, value]) => [key, format(value, 2)])), lines }
}
