import { normalizeQuantity, quantityError } from './quantity.js'

const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
const text = value => typeof value === 'string' ? value.trim() : ''
const money = value => { const v = text(value).replace(',', '.'); return /^\d{1,12}(?:\.\d{1,2})?$/.test(v) ? v : null }
const match = (items, value, fields) => {
  const needle = normalize(value)
  if (!needle) return null
  const found = items.filter(item => fields.some(field => normalize(item[field]) === needle))
  return found.length === 1 ? found[0] : null
}

// Model output is untrusted: only prepare a preview from known actions and exact records.
export function prepareAssistantAction(proposal, data, requestId) {
  if (!proposal || typeof proposal !== 'object') return { error: 'No pude preparar la operación. Inténtalo nuevamente.' }
  const { tipo } = proposal
  if (tipo === 'crear_bodega') {
    const name = text(proposal.nombre)
    if (!name || name.length > 191) return { error: 'Indica el nombre completo de la bodega.' }
    if (data.locations.some(item => normalize(item.name) === normalize(name))) return { error: 'Ya existe una ubicación con ese nombre. Revísala antes de crear otra.' }
    return { title: 'Crear bodega', details: [`Nombre: ${name}`], path: '/locations', body: { name } }
  }
  if (tipo === 'crear_categoria' || tipo === 'crear_proveedor') {
    const name = text(proposal.nombre)
    if (!name || name.length > 191) return { error: 'Indica el nombre completo para crear el registro.' }
    const isCategory = tipo === 'crear_categoria'
    const existing = isCategory ? data.categories : data.suppliers
    if (existing.some(item => normalize(item.name) === normalize(name))) return { error: 'Ya existe un registro con ese nombre. Revísalo antes de crear otro.' }
    return { title: isCategory ? 'Crear categoría' : 'Crear proveedor', details: [`Nombre: ${name}`], path: isCategory ? '/categories' : '/suppliers', body: { name } }
  }
  if (tipo === 'crear_producto') {
    const code = text(proposal.codigo), name = text(proposal.nombre), unit = text(proposal.presentacion)
    const category = match(data.categories, proposal.categoria, ['name'])
    const cost = money(proposal.costo), price = money(proposal.precio), minimum = text(proposal.minimo)
    if (!code || code.length > 100 || !name || name.length > 191 || !unit || unit.length > 50 || !category || cost === null || price === null || !minimum || quantityError(minimum)) return { error: 'Para crear el producto necesito código, nombre, presentación, categoría existente, costo y precio por presentación, y existencia mínima. Indícalos sin omitir ninguno.' }
    if (data.products.some(item => normalize(item.code) === normalize(code))) return { error: 'Ya existe un producto con ese código.' }
    return { title: 'Crear producto', details: [`Código: ${code}`, `Nombre: ${name}`, `Presentación: ${unit}`, `Categoría: ${category.name}`, `Costo por presentación: ₡${cost}`, `Precio por presentación: ₡${price}`, `Existencia mínima: ${minimum}`, 'Se creará sin existencias; registra una entrada para agregarlas.'], path: '/products', body: { code, name, unit, categoryId: category.id, cost, price, minimum: normalizeQuantity(minimum) } }
  }
  if (tipo === 'entrada' || tipo === 'salida') {
    const product = match(data.products.filter(item => item.active), proposal.producto, ['name', 'code'])
    const location = match(data.locations.filter(item => item.active), proposal.ubicacion, ['name'])
    const quantity = text(proposal.cantidad)
    if (!product || !location || !quantity || quantityError(quantity, true)) return { error: 'Indica un producto y una ubicación existentes con su nombre exacto, y una cantidad mayor que cero.' }
    const stock = product.stocks?.find(item => item.locationId === location.id)?.quantity ?? '0'
    if (tipo === 'salida' && Number(normalizeQuantity(quantity)) > Number(stock)) return { error: `No hay suficiente existencia de ${product.name} en ${location.name}. Hay ${stock} ${product.unit}.` }
    return { title: tipo === 'entrada' ? 'Registrar entrada' : 'Registrar salida', details: [`Producto: ${product.name} (${product.code})`, `Cantidad: ${quantity} ${product.unit}`, `Ubicación: ${location.name}`, `Existencia actual: ${stock} ${product.unit}`], path: '/movements', body: { type: tipo === 'entrada' ? 'ENTRY' : 'EXIT', productId: product.id, locationId: location.id, quantity: normalizeQuantity(quantity), requestId } }
  }
  return { error: 'Todavía no puedo hacer esa operación desde el chat. Usa la sección correspondiente del sistema.' }
}
