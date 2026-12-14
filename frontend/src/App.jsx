import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeftRight, ArrowRight, BarChart3, Boxes, ChevronLeft, ChevronRight, ClipboardList, Download, Eye, EyeOff, FileArchive, FileText, House, Layers, LockKeyhole, LogOut, Mail, Plus, Sparkles, Truck, Upload, Warehouse } from 'lucide-react'
import { buildMovementSeries } from './movement-chart'
import { normalizeQuantity, quantityError } from './quantity'
import { prepareCount } from './inventory-count'
import { prepareAssistantAction } from './assistant-actions'
import { createGeminiMonitor } from './gemini-monitor'
import { useOfflineInventory } from './use-offline-inventory'
import { rememberLocalAccess, verifyLocalAccess } from './local-auth'
import { openLocalInventory } from './local-inventory'
import { Capacitor } from '@capacitor/core'
import { geminiVault } from './gemini-vault'

const API = import.meta.env.VITE_API_BASE_URL || '/api'
const nav = [
  { id: 'dashboard', label: 'Inicio', icon: House }, { id: 'inventory', label: 'Inventario', icon: Layers },
  { id: 'movements', label: 'Movimientos', icon: ArrowLeftRight }, { id: 'counts', label: 'Conteos', icon: ClipboardList },
  { id: 'suppliers', label: 'Proveedores', icon: Truck }, { id: 'locations', label: 'Ubicaciones', icon: Warehouse },
  { id: 'invoices', label: 'Facturas', icon: FileText }, { id: 'reports', label: 'Reportes', icon: BarChart3 },
  { id: 'assistant', label: 'Asistente', icon: Sparkles },
  { id: 'transfer', label: 'Pasar datos', icon: FileArchive },
]
const uid = () => globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
const vals = form => Object.fromEntries(new FormData(form).entries())
const amount = n => Number(n || 0).toLocaleString('es-CR', { maximumFractionDigits: 3 })
const reviewDifference = (value, baseline) => { const difference = Number(value) - Number(baseline); return difference === 0 ? 'Coinciden' : `${difference > 0 ? '+' : '−'}${amount(Math.abs(difference))}` }
const date = value => value ? new Date(value).toLocaleString('es-CR') : '—'
const costaRicaDate = value => new Date(value).toLocaleString('es-CR', { timeZone: 'America/Costa_Rica' })

async function call(path, token, options = {}) {
  const response = await fetch(`${API}${path}`, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    const e = new Error(error.message || `Error ${response.status}`); e.status = response.status; throw e
  }
  return options.binary ? response.blob() : response.json()
}
const post = (path, token, body) => call(path, token, { method: 'POST', body: JSON.stringify(body) })
const patch = (path, token, body) => call(path, token, { method: 'PATCH', body: JSON.stringify(body) })
function Field({ label, children }) { return <label className="form-field">{label}{children}</label> }
function Empty({ children = 'Todavía no hay registros.' }) { return <p className="empty-state">{children}</p> }
function Panel({ title, children }) { return <article className="panel form-card"><h2 className="panel-title form-title">{title}</h2>{children}</article> }
function Table({ columns, children }) { return <div className="panel table-wrap"><table><thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead><tbody>{children}</tbody></table></div> }
function Submit({ children }) { return <button className="button-primary" type="submit">{children}</button> }
function QuantityInput({ positive = false, onChange, ...props }) {
  const validate = event => event.currentTarget.setCustomValidity(quantityError(event.currentTarget.value, positive))
  return <input {...props} type="text" inputMode="decimal" onChange={event => { validate(event); onChange?.(event) }} onInvalid={validate} />
}

const COUNT_DRAFT_KEY = 'rag_inventory_count_draft_v1'
function readCountDraft() {
  try { const draft = JSON.parse(sessionStorage.getItem(COUNT_DRAFT_KEY) || '{}'); return draft && typeof draft === 'object' && !Array.isArray(draft) ? Object.fromEntries(Object.entries(draft).filter(([, value]) => typeof value === 'string')) : {} } catch { return {} }
}
function CountForm({ products, locations, onSave }) {
  const [values, setValues] = useState(readCountDraft)
  const [selectedProductId, setSelectedProductId] = useState(''), [validation, setValidation] = useState(null)
  useEffect(() => { try { if (Object.keys(values).length) sessionStorage.setItem(COUNT_DRAFT_KEY, JSON.stringify(values)); else sessionStorage.removeItem(COUNT_DRAFT_KEY) } catch { /* El conteo sigue disponible mientras la pantalla esté abierta. */ } }, [values])
  useEffect(() => { if (validation?.focusId) document.getElementById(validation.focusId)?.focus() }, [validation, selectedProductId])
  const result = prepareCount(products, locations, values)
  const filtered = products
  const selectedProduct = filtered.find(product => String(product.id) === selectedProductId)
  const selectedIndex = filtered.findIndex(product => String(product.id) === selectedProductId)
  const completedLocations = selectedProduct ? locations.filter(location => { const value = values[`${selectedProduct.id}:${location.id}`] ?? ''; return value !== '' && !quantityError(value) }).length : 0
  const updateValue = (key, value) => { setValues(current => ({ ...current, [key]: value })); setValidation(null) }
  const reset = () => { try { sessionStorage.removeItem(COUNT_DRAFT_KEY) } catch { /* La limpieza en memoria sigue funcionando. */ } setValues({}); setSelectedProductId(''); setValidation(null) }
  function submitCount(event) {
    event.preventDefault()
    if (result.total > 10000) { setValidation({ message: 'Este conteo supera el límite de 10.000 cantidades. Necesita una forma de registro por partes.' }); return }
    if (result.firstError) {
      const { product, location, message } = result.firstError
      setSelectedProductId(String(product.id)); setValidation({ message: `${product.name} · ${location.name}: ${message}`, focusId: `count-${product.id}-${location.id}` }); return
    }
    onSave(result.items, reset)
  }
  return <form className="count-form" onSubmit={submitCount} noValidate>
    <div className="count-overview"><div><strong>Avance del conteo</strong><p>{result.complete} de {result.total} cantidades completas</p></div><progress value={result.complete} max={result.total} aria-label="Cantidades completadas" /></div>
    <p className="count-instructions">Selecciona un producto y escribe cuánto contaste en cada ubicación, incluso si es cero. El conteo no cambia las existencias.</p>
    <div className="count-picker"><Field label="¿Qué producto estás contando?"><select value={selectedProductId && selectedIndex >= 0 ? selectedProductId : ''} onChange={event => { setSelectedProductId(event.target.value); setValidation(null) }}><option value="">Selecciona un producto</option>{filtered.map(product => <option key={product.id} value={product.id}>{product.name} · {product.unit} ({product.code})</option>)}</select></Field></div>
    {validation && <p className="notice error" role="alert">{validation.message}</p>}
    {selectedProduct && <section className="count-location-section" key={selectedProduct.id} aria-labelledby="count-location-title"><div className="count-location-heading"><h3 id="count-location-title">Cantidades por ubicación</h3><span>{completedLocations} de {locations.length} completas</span></div><div className="count-location-grid">{locations.map(location => { const key = `${selectedProduct.id}:${location.id}`; return <label key={location.id} className="count-location"><span>{location.name}</span><QuantityInput id={`count-${selectedProduct.id}-${location.id}`} value={values[key] ?? ''} onChange={event => updateValue(key, event.target.value)} placeholder="Cantidad" aria-label={`${selectedProduct.name}, ${location.name}`} /></label> })}</div></section>}
    {selectedProduct && filtered.length > 1 && <nav className="count-pagination" aria-label="Cambiar producto"><button type="button" className="button-secondary" disabled={selectedIndex === 0} onClick={() => { setSelectedProductId(String(filtered[selectedIndex - 1].id)); setValidation(null) }}>Anterior</button><span>Producto {selectedIndex + 1} de {filtered.length}</span><button type="button" className="button-secondary" disabled={selectedIndex === filtered.length - 1} onClick={() => { setSelectedProductId(String(filtered[selectedIndex + 1].id)); setValidation(null) }}>Siguiente</button></nav>}
    <div className="count-save"><p>Lo escrito se conserva en esta pestaña. Guarda el conteo cuando completes todos los productos.</p><Submit>Guardar conteo</Submit></div>
  </form>
}

function InventoryReviewForm({ products, locations, onSave }) {
  const [productId, setProductId] = useState(''), [locationId, setLocationId] = useState(''), [quantity, setQuantity] = useState('')
  const [requestId, setRequestId] = useState(uid), [saved, setSaved] = useState(null)
  const product = products.find(item => String(item.id) === productId)
  const location = locations.find(item => String(item.id) === locationId)
  const systemQuantity = product?.stocks.find(stock => String(stock.locationId) === locationId)?.quantity ?? 0
  const change = (setter, value) => { setter(value); setRequestId(uid()); setSaved(null) }
  const finish = review => { setSaved(review); setQuantity(''); setRequestId(uid()) }
  return <><p className="inventory-step-help">Cuenta un producto en una bodega y compara el resultado. La revisión no cambia las existencias.</p>
    <form onSubmit={event => { event.preventDefault(); onSave({ requestId, productId: Number(productId), locationId: Number(locationId), quantity: normalizeQuantity(quantity) }, finish) }}>
      <div className="form-grid"><Field label="Producto"><select value={productId} required onChange={event => change(setProductId, event.target.value)}><option value="">Selecciona un producto</option>{products.map(item => <option key={item.id} value={item.id}>{item.name} · {item.unit} ({item.code})</option>)}</select></Field><Field label="Ubicación"><select value={locationId} required onChange={event => change(setLocationId, event.target.value)}><option value="">Selecciona una ubicación</option>{locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Cantidad que contaste"><QuantityInput value={quantity} onChange={event => change(setQuantity, event.target.value)} placeholder="Ej. 10" required /></Field></div>
      {product && location && <p className="movement-stock">El sistema registra <strong>{amount(systemQuantity)} {product.unit}</strong> en <strong>{location.name}</strong>. Al guardar, se comparará con la cantidad contada y la revisión anterior.</p>}
      <div className="form-actions"><Submit>Guardar revisión</Submit></div>
    </form>
    {saved && <section className="review-result" aria-live="polite"><h3>Resultado de la revisión</h3><p>{saved.productName} · {saved.locationName} · {saved.productUnit}</p><div className="review-result-grid"><div><span>Contaste</span><strong>{amount(saved.quantity)}</strong></div><div><span>El sistema tenía</span><strong>{amount(saved.systemQuantity)}</strong></div><div><span>Diferencia con el sistema</span><strong>{reviewDifference(saved.quantity, saved.systemQuantity)}</strong></div><div><span>Conteo anterior</span><strong>{saved.previousQuantity === null ? 'Sin revisión anterior' : amount(saved.previousQuantity)}</strong>{saved.previousAt && <span>{costaRicaDate(saved.previousAt)} · hora de Costa Rica</span>}</div><div><span>Cambio desde el conteo anterior</span><strong>{saved.previousQuantity === null ? 'Sin comparación' : reviewDifference(saved.quantity, saved.previousQuantity)}</strong></div></div><p>Las diferencias necesitan revisión: por sí solas no confirman una venta. Las existencias no se modificaron.</p></section>}
  </>
}

function ReviewHistory({ reviews }) {
  return <div className="review-history">{reviews.map(review => <article key={review.id}><strong>{review.productName} · {review.locationName}</strong><span>{costaRicaDate(review.createdAt)} · Contado: {amount(review.quantity)} {review.productUnit} · Sistema: {amount(review.systemQuantity)} · Diferencia: {reviewDifference(review.quantity, review.systemQuantity)}</span><span>{review.previousQuantity === null ? 'Sin conteo anterior' : `Conteo anterior: ${amount(review.previousQuantity)} · Cambio: ${reviewDifference(review.quantity, review.previousQuantity)}`}</span></article>)}<p className="muted-note">Se muestra el historial disponible en esta sección.</p></div>
}

function ProductActions({ product, onEdit, onToggle }) {
  return <div className="product-actions"><button type="button" className="button-secondary" aria-label={`Editar ${product.name}`} onClick={() => onEdit(product)}>Editar</button><button type="button" className="button-secondary" aria-label={`${product.active ? 'Desactivar' : 'Reactivar'} ${product.name}`} onClick={() => onToggle(product)}>{product.active ? 'Desactivar' : 'Reactivar'}</button></div>
}

function ProductEdit({ product, categories, suppliers, onSave, onCancel }) {
  return <section id="product-edit" className="product-edit section-gap"><Panel title={`Editar ${product.name}`}><p className="inventory-step-help">Actualiza los datos del producto. La cantidad se modifica registrando entradas o salidas.</p><form onSubmit={event => { event.preventDefault(); const v = vals(event.currentTarget); onSave({ code: v.code, name: v.name, categoryId: Number(v.categoryId), supplierId: v.supplierId ? Number(v.supplierId) : null, minimum: normalizeQuantity(v.minimum), cost: v.cost, price: v.price }) }}><div className="form-grid"><Field label="Código"><input name="code" defaultValue={product.code} required /></Field><Field label="Nombre"><input name="name" defaultValue={product.name} required /></Field><Field label="Categoría"><select name="categoryId" defaultValue={product.categoryId} required>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Proveedor (opcional)"><select name="supplierId" defaultValue={product.supplierId || ''}><option value="">Sin proveedor</option>{suppliers.filter(s => s.active || s.id === product.supplierId).map(s => <option key={s.id} value={s.id}>{s.name}{s.active ? '' : ' (inactivo)'}</option>)}</select></Field><Field label="Existencia mínima"><QuantityInput name="minimum" defaultValue={product.minimum} required /></Field><Field label="Costo"><input name="cost" type="number" min="0" step="0.01" defaultValue={product.cost} required /></Field><Field label="Precio"><input name="price" type="number" min="0" step="0.01" defaultValue={product.price} required /></Field></div><p className="muted-note">Presentación: {product.unit}. Para conservar el significado del historial, no se modifica desde esta pantalla.</p><div className="form-actions"><button type="button" className="button-secondary" onClick={onCancel}>Cancelar</button><Submit>Guardar cambios</Submit></div></form></Panel></section>
}

function MovementChart({ movements }) {
  const [days, setDays] = useState(7)
  const series = buildMovementSeries(movements, days)
  const max = Math.max(1, ...series.flatMap(item => [item.entries, item.exits]))
  const total = series.reduce((sum, item) => sum + item.entries + item.exits, 0)
  return <section className="movement-chart panel" aria-labelledby="chart-title"><div className="chart-heading"><div><h2 id="chart-title">Actividad del inventario</h2><p>Entradas y salidas registradas por día</p></div><div className="chart-period" role="group" aria-label="Período del gráfico"><button type="button" aria-pressed={days === 7} onClick={() => setDays(7)}>7 días</button><button type="button" aria-pressed={days === 14} onClick={() => setDays(14)}>14 días</button></div></div><p className="chart-note">Cuenta movimientos, no unidades. Hora de Costa Rica. {movements.length >= 100 ? 'Se consideran solo los últimos 100 movimientos; pueden faltar registros.' : 'Se consideran los movimientos disponibles.'}</p>{total ? <div className="chart-scroll"><div className={`chart-columns ${days === 14 ? 'chart-columns-wide' : ''}`} aria-hidden="true">{series.map(item => <div className="chart-day" key={item.key}><div className="chart-bars"><span className="chart-bar entry" style={{ height: `${item.entries / max * 100}%` }} /><span className="chart-bar exit" style={{ height: `${item.exits / max * 100}%` }} /></div><small>{item.label}</small></div>)}</div></div> : <p className="chart-empty">No hay movimientos en este período.</p>}<div className="chart-legend"><span><i className="entry" /> Entradas</span><span><i className="exit" /> Salidas</span></div><details className="chart-details"><summary>Ver datos del gráfico</summary><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Entradas</th><th>Salidas</th></tr></thead><tbody>{series.map(item => <tr key={item.key}><td>{item.label}</td><td>{item.entries}</td><td>{item.exits}</td></tr>)}</tbody></table></div></details></section>
}

function Dashboard({ data, products, locations, setView }) {
  const activeProducts = products.filter(product => product.active)
  const byLocation = locations.map(location => ({
    ...location,
    productCount: activeProducts.filter(product => product.stocks.some(stock => stock.locationId === location.id && Number(stock.quantity) > 0)).length,
  }))
  const maxProducts = Math.max(1, ...byLocation.map(location => location.productCount))
  const lowStock = activeProducts.filter(product => Number(product.stock) <= Number(product.minimum)).slice(0, 5)
  const recent = data.movements.slice(0, 5)
  return <div className="home-dashboard">
    <header className="home-heading"><div><span className="home-overline">AGRÍCOLA RANCHO GRANDE</span><h1>Hola, don Andrés</h1><p>Resumen del inventario agrícola</p></div><button type="button" className="home-primary" onClick={() => setView('movements')}><Plus size={19} aria-hidden="true" /> Registrar movimiento</button></header>
    <section className="home-stats" aria-label="Resumen del inventario">
      <article className="home-stat"><span className="home-stat-icon"><Boxes size={24} aria-hidden="true" /></span><div><span>Productos activos</span><strong>{data.summary.products}</strong></div></article>
      <article className="home-stat home-stat-warning"><span className="home-stat-icon"><AlertTriangle size={24} aria-hidden="true" /></span><div><span>Existencia baja o agotada</span><strong>{data.summary.lowStock}</strong></div></article>
      <article className="home-stat"><span className="home-stat-icon"><ArrowLeftRight size={24} aria-hidden="true" /></span><div><span>Movimientos recientes</span><strong>{data.movements.length}</strong><small>Hasta los últimos 100</small></div></article>
      <article className="home-stat"><span className="home-stat-icon"><BarChart3 size={24} aria-hidden="true" /></span><div><span>Valor estimado al costo</span><strong>₡{amount(data.summary.inventoryCost)}</strong></div></article>
    </section>
    <div className="home-grid">
      <section className="home-card home-chart" aria-labelledby="home-chart-title"><div className="home-card-heading"><div><h2 id="home-chart-title">Inventario por ubicación</h2><p>Productos distintos con existencias en cada ubicación</p></div><BarChart3 size={20} aria-hidden="true" /></div>{byLocation.length ? <div className="home-bars">{byLocation.map(location => <div className="home-bar-row" key={location.id}><span>{location.name}</span><div className="home-bar-track"><div className="home-bar-fill" style={{ width: `${location.productCount / maxProducts * 100}%` }} /></div><strong>{location.productCount}</strong></div>)}</div> : <Empty>Agrega una ubicación para comenzar.</Empty>}</section>
      <section className="home-card" aria-labelledby="home-locations-title"><div className="home-card-heading"><div><h2 id="home-locations-title">Ubicaciones</h2><p>Tus lugares de almacenamiento</p></div><Warehouse size={20} aria-hidden="true" /></div>{byLocation.length ? <ul className="home-location-list">{byLocation.map(location => <li key={location.id}><span className="home-location-icon"><Warehouse size={19} aria-hidden="true" /></span><strong>{location.name}</strong><span className="home-count">{location.productCount} {location.productCount === 1 ? 'producto' : 'productos'}</span></li>)}</ul> : <Empty>Todavía no hay ubicaciones activas.</Empty>}<button type="button" className="home-link" onClick={() => setView('locations')}>Ver ubicaciones <ArrowRight size={16} aria-hidden="true" /></button></section>
      <section className="home-card" aria-labelledby="home-low-title"><div className="home-card-heading"><div><h2 id="home-low-title">Existencias bajas</h2><p>Según el mínimo y la existencia total</p></div><AlertTriangle size={20} aria-hidden="true" /></div>{lowStock.length ? <ul className="home-simple-list">{lowStock.map(product => <li key={product.id}><span><strong>{product.name}</strong><small>{product.code} · {product.unit}</small></span><span className="home-low-count">{amount(product.stock)}</span></li>)}</ul> : <Empty>No hay productos con existencias bajas.</Empty>}<button type="button" className="home-link" onClick={() => setView('inventory')}>Ver inventario <ArrowRight size={16} aria-hidden="true" /></button></section>
      <section className="home-card" aria-labelledby="home-recent-title"><div className="home-card-heading"><div><h2 id="home-recent-title">Movimientos recientes</h2><p>Últimas entradas y salidas registradas</p></div><ArrowLeftRight size={20} aria-hidden="true" /></div>{recent.length ? <ul className="home-simple-list">{recent.map(movement => <li key={movement.id}><span><strong>{movement.product.name}</strong><small>{date(movement.createdAt)} · {movement.location.name}</small></span><span className={`home-movement ${movement.type === 'ENTRY' ? 'is-entry' : 'is-exit'}`}>{movement.type === 'ENTRY' ? 'Entrada' : 'Salida'} · {amount(movement.quantity)} {movement.product.unit}</span></li>)}</ul> : <Empty>Aún no hay movimientos registrados.</Empty>}<button type="button" className="home-link" onClick={() => setView('movements')}>Ver movimientos <ArrowRight size={16} aria-hidden="true" /></button></section>
    </div>
    <MovementChart movements={data.movements} />
    <section className="home-quick" aria-labelledby="home-quick-title"><h2 id="home-quick-title">Accesos rápidos</h2><div className="dashboard-actions"><button type="button" className="dashboard-action" onClick={() => setView('inventory')}><span className="action-icon"><Boxes size={21} aria-hidden="true" /></span><span><strong>Revisar inventario</strong><small>Consulta productos y existencias</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button><button type="button" className="dashboard-action" onClick={() => setView('counts')}><span className="action-icon"><ClipboardList size={21} aria-hidden="true" /></span><span><strong>Revisar conteos</strong><small>Compara cantidades por bodega</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button><button type="button" className="dashboard-action" onClick={() => setView('reports')}><span className="action-icon"><BarChart3 size={21} aria-hidden="true" /></span><span><strong>Ir a reportes</strong><small>Descarga tus reportes</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button></div></section>
  </div>
}

function OfflineCatalog({ kind, items, onSave }) {
  const [editing, setEditing] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const label = kind === 'suppliers' ? 'proveedor' : kind === 'locations' ? 'ubicación' : 'categoría'
  async function submit(event) {
    event.preventDefault(); const form = event.currentTarget
    setBusy(true); setError(''); setMessage('')
    try { await onSave(kind, { ...(editing ? { id: editing.id } : {}), ...vals(form) }); form.reset(); setEditing(null); setMessage('Guardado en este dispositivo.') }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function toggle(item) {
    setBusy(true); setError(''); setMessage('')
    try { await onSave(kind, { id: item.id, active: !item.active }); setMessage('Estado guardado en este dispositivo.') }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <div className="section-gap"><Panel title={`${editing ? 'Editar' : 'Agregar'} ${label}`}><form key={`${kind}-${editing?.id || 'new'}`} onSubmit={submit}><div className="form-grid"><Field label="Nombre"><input name="name" defaultValue={editing?.name || ''} maxLength="191" required /></Field>{kind === 'suppliers' && <><Field label="Contacto"><input name="contact" defaultValue={editing?.contact || ''} maxLength="191" /></Field><Field label="Teléfono"><input name="phone" defaultValue={editing?.phone || ''} maxLength="60" /></Field><Field label="Correo"><input name="email" type="email" defaultValue={editing?.email || ''} maxLength="191" /></Field><Field label="Notas"><input name="notes" defaultValue={editing?.notes || ''} maxLength="5000" /></Field></>}</div><div className="form-actions"><button className="button-primary" disabled={busy}>Guardar</button>{editing && <button type="button" className="button-secondary" onClick={() => setEditing(null)}>Cancelar</button>}</div></form>{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}</Panel><div className="section-gap"><Panel title={`Registros en este dispositivo`}>{items.length ? items.map(item => <div className="product-actions" key={item.id}><strong>{item.name}{item.active === false ? ' (inactivo)' : ''}</strong><button type="button" className="button-secondary" onClick={() => setEditing(item)}>Editar</button>{kind !== 'categories' && <button type="button" className="button-secondary" disabled={busy} onClick={() => toggle(item)}>{item.active ? 'Desactivar' : 'Reactivar'}</button>}</div>) : <Empty />}</Panel></div></div>
}

function OfflineProducts({ local, onSave }) {
  const [editing, setEditing] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState('')
  async function save(input, finish) {
    setError(''); setMessage('')
    try { await onSave(input); finish?.(); setMessage('Guardado en este dispositivo.') }
    catch (e) { setError(e.message) }
  }
  return <div className="section-gap"><Panel title="Nuevo producto"><form onSubmit={event => { event.preventDefault(); const form = event.currentTarget, values = vals(form); save({ ...values, categoryId: Number(values.categoryId), supplierId: values.supplierId ? Number(values.supplierId) : null, minimum: normalizeQuantity(values.minimum) }, () => form.reset()) }}><div className="form-grid"><Field label="Código"><input name="code" maxLength="100" required /></Field><Field label="Nombre"><input name="name" maxLength="191" required /></Field><Field label="Presentación"><input name="unit" maxLength="50" required /></Field><Field label="Categoría"><select name="categoryId" required defaultValue=""><option value="">Selecciona una categoría</option>{local.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Proveedor"><select name="supplierId"><option value="">Sin proveedor</option>{local.suppliers.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field><Field label="Existencia mínima"><QuantityInput name="minimum" defaultValue="0" required /></Field><Field label="Costo"><input name="cost" type="number" min="0" step="0.01" defaultValue="0" required /></Field><Field label="Precio"><input name="price" type="number" min="0" step="0.01" defaultValue="0" required /></Field></div><div className="form-actions"><Submit>Guardar producto</Submit></div></form>{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}</Panel>{local.products.map(product => <div className="product-actions" key={product.id}><strong>{product.name}{!product.active && ' (inactivo)'}</strong><button type="button" className="button-secondary" onClick={() => setEditing(product)}>Editar</button><button type="button" className="button-secondary" onClick={() => save({ id: product.id, active: !product.active })}>{product.active ? 'Desactivar' : 'Reactivar'}</button></div>)}{editing && <ProductEdit key={editing.id} product={editing} categories={local.categories} suppliers={local.suppliers} onSave={changes => save({ id: editing.id, ...changes }, () => setEditing(null))} onCancel={() => setEditing(null)} />}</div>
}

function OfflineInvoiceList({ invoices }) {
  const [problem, setProblem] = useState(''), [preparing, setPreparing] = useState(null)
  async function download(invoice) {
    setProblem(''); setPreparing(invoice.id)
    try {
      const { createInvoiceCopyPdf } = await import('./local-reports')
      const { deliverFile } = await import('./deliver-file')
      await deliverFile(await createInvoiceCopyPdf(invoice), `copia-interna-${invoice.id}.pdf`)
    } catch (error) { setProblem(error.message || 'No se pudo preparar el PDF.') } finally { setPreparing(null) }
  }
  return <Panel title="Facturas guardadas">{problem && <p className="notice error" role="alert">{problem}</p>}{invoices.length ? <Table columns={['Fecha', 'Cliente', 'Tipo', 'Total', 'Copia']}>
    {invoices.slice().sort((a, b) => b.id - a.id).map(invoice => <tr key={invoice.id}><td>{date(invoice.issuedAt || invoice.createdAt)}</td><td>{invoice.customerName}</td><td>{invoice.kind === 'DRAFT' ? 'Borrador' : 'Referencia externa'}</td><td>{invoice.currency} {amount(invoice.total)}</td><td><button type="button" className="button-secondary" disabled={preparing !== null} aria-label={`Descargar copia de ${invoice.customerName}`} onClick={() => download(invoice)}>{preparing === invoice.id ? 'Preparando…' : 'Descargar PDF'}</button></td></tr>)}
  </Table> : <Empty />}</Panel>
}

function OfflineInvoices({ local, onSave }) {
  const [kind, setKind] = useState('DRAFT'), [lines, setLines] = useState(() => [uid()]), [requestId, setRequestId] = useState(uid)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  async function submit(event) {
    event.preventDefault(); const form = event.currentTarget, values = vals(form)
    setBusy(true); setError(''); setMessage('')
    try {
      const payload = { requestId, kind, customerName: values.customerName, customerIdentification: values.customerIdentification, customerEmail: values.customerEmail, currency: values.currency, saleCondition: values.saleCondition, creditDays: values.creditDays || null, paymentMethod: values.paymentMethod, notes: values.notes, lines: lines.map(id => ({ code: values[`code-${id}`], description: values[`description-${id}`], unit: values[`unit-${id}`], quantity: values[`quantity-${id}`], unitPrice: values[`unitPrice-${id}`], discount: values[`discount-${id}`], tax: values[`tax-${id}`] })), ...(kind === 'EXTERNAL_RECORDED' ? { externalNumber: values.externalNumber, externalKey: values.externalKey, issuedAt: new Date(values.issuedAt).toISOString() } : {}) }
      await onSave(payload); setRequestId(uid()); setLines([uid()]); form.reset(); setMessage('Registro guardado en este dispositivo.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <><p className="notice">Son registros internos o referencias externas: no emiten facturas electrónicas ni descuentan inventario.</p><details><summary className="button-secondary">Crear registro local</summary><Panel title="Datos de la factura"><form onSubmit={submit}><div className="form-grid"><Field label="Tipo"><select value={kind} onChange={event => setKind(event.target.value)}><option value="DRAFT">Borrador interno</option><option value="EXTERNAL_RECORDED">Factura emitida externamente</option></select></Field><Field label="Cliente"><input name="customerName" maxLength="191" required /></Field><Field label="Identificación"><input name="customerIdentification" maxLength="50" /></Field><Field label="Correo"><input name="customerEmail" type="email" maxLength="191" /></Field><Field label="Moneda"><input name="currency" defaultValue="CRC" minLength="3" maxLength="3" required /></Field><Field label="Condición de venta"><input name="saleCondition" required /></Field><Field label="Días de crédito"><input name="creditDays" type="number" min="0" max="3650" /></Field><Field label="Medio de pago"><input name="paymentMethod" maxLength="100" /></Field>{kind === 'EXTERNAL_RECORDED' && <><Field label="Número externo"><input name="externalNumber" maxLength="100" required /></Field><Field label="Clave externa"><input name="externalKey" maxLength="100" required /></Field><Field label="Fecha y hora"><input name="issuedAt" type="datetime-local" required /></Field></>}<Field label="Notas"><input name="notes" maxLength="500" /></Field></div><p className="muted-note">Indica el impuesto de cada línea según el comprobante; la aplicación no determina la tarifa fiscal.</p>{lines.map((id, index) => <div className="invoice-line" key={id}><h3>Línea {index + 1}</h3><div className="form-grid"><Field label="Código"><input name={`code-${id}`} maxLength="100" /></Field><Field label="Producto o servicio"><input name={`description-${id}`} required /></Field><Field label="Presentación"><input name={`unit-${id}`} required /></Field><Field label="Cantidad"><input name={`quantity-${id}`} type="number" step="0.001" min="0.001" required /></Field><Field label="Precio unitario"><input name={`unitPrice-${id}`} type="number" step="0.01" min="0" required /></Field><Field label="Descuento"><input name={`discount-${id}`} type="number" step="0.01" min="0" defaultValue="0" required /></Field><Field label="Impuesto"><input name={`tax-${id}`} type="number" step="0.01" min="0" required /></Field></div>{lines.length > 1 && <button type="button" className="button-secondary" onClick={() => setLines(current => current.filter(item => item !== id))}>Quitar línea</button>}</div>)}{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}<div className="form-actions"><button type="button" className="button-secondary" disabled={lines.length >= 100} onClick={() => setLines(current => [...current, uid()])}>Agregar línea</button><button className="button-primary" disabled={busy}>Guardar registro</button></div></form></Panel></details><div className="section-gap"><OfflineInvoiceList invoices={local.invoices} /></div></>
}

function OfflineTransfer({ local, hasBackup, onReplace }) {
  const [file, setFile] = useState(null), [preview, setPreview] = useState(null), [expected, setExpected] = useState(''), [backupAvailable, setBackupAvailable] = useState(false), [restoreExpected, setRestoreExpected] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  const complete = local.catalogsReady && local.historyReady && local.movementsReady
  useEffect(() => { let active = true; hasBackup().then(value => { if (active) setBackupAvailable(value) }).catch(() => {}); return () => { active = false } }, [hasBackup, local])
  async function download() {
    setBusy(true); setError(''); setMessage('')
    try {
      if (!complete) throw new Error('Esta copia no contiene todos los catálogos e historiales. No se puede crear un ZIP completo.')
      const { createLocalTransfer } = await import('./local-transfer')
      const bytes = await createLocalTransfer(local), { deliverFile } = await import('./deliver-file')
      await deliverFile(new Blob([bytes], { type: 'application/zip' }), `rancho-grande-${new Date().toISOString().slice(0, 10)}.zip`)
      setMessage('Archivo preparado. Guárdalo en un lugar seguro y pásalo al otro dispositivo.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function inspect() {
    if (!file) return
    setBusy(true); setError(''); setMessage(''); setPreview(null)
    try {
      const { readLocalTransfer } = await import('./local-transfer'), parsed = await readLocalTransfer(file)
      if (!parsed.flags.catalogsReady || !parsed.flags.historyReady || !parsed.flags.movementsReady) throw new Error('El ZIP no contiene una copia completa; no se cargará.')
      setPreview(parsed); setExpected(JSON.stringify(local))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function replace(restore = false) {
    setBusy(true); setError(''); setMessage('')
    try {
      await onReplace(preview, restore ? restoreExpected : expected, restore)
      setPreview(null); setFile(null); setRestoreExpected(''); setBackupAvailable(true)
      setMessage(restore ? 'Se restauró la copia anterior. La información que había antes de restaurar quedó disponible para deshacer.' : 'Datos cargados en este dispositivo. Se guardó una copia de lo que había antes para poder deshacer.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <><div className="page-heading"><div><h1>Pasar datos</h1><p>Traslada una copia entre computadora y teléfono, sin Internet.</p></div></div><p className="notice">Cada dispositivo conserva su propia información. El ZIP copia un estado completo; no combina cambios posteriores. El archivo contiene datos del negocio y no está cifrado.</p><div className="transfer-grid"><Panel title="1. Descargar copia"><p>Incluye productos, ubicaciones, proveedores, existencias, movimientos, conteos y facturas. No incluye la cuenta ni claves de Gemini.</p><button type="button" className="button-primary" disabled={busy || !complete} onClick={download}><Download size={18} /> Descargar ZIP</button>{!complete && <p className="notice error">Esta copia local está incompleta. No se puede exportar hasta recuperar sus catálogos e historiales.</p>}</Panel><Panel title="2. Cargar copia"><p>Al cargarla se reemplazarán los datos de este dispositivo. Se guardará una copia local de los datos anteriores para deshacer la última carga.</p><Field label="Selecciona un ZIP de Rancho Grande"><input type="file" accept=".zip,application/zip" onChange={event => { setFile(event.target.files?.[0] || null); setPreview(null); setError(''); setMessage('') }} /></Field><button type="button" className="button-secondary" disabled={!file || busy} onClick={inspect}>Revisar archivo</button>{preview && <section className="transfer-preview"><h3>Contenido del archivo</h3><p>Creado: {date(preview.exportedAt)}</p><ul><li>{preview.counts.products} productos</li><li>{preview.counts.locations} ubicaciones · {preview.counts.categories} categorías · {preview.counts.suppliers} proveedores</li><li>{preview.counts.movements} movimientos · {preview.counts.counts} conteos · {preview.counts.reviews} revisiones</li><li>{preview.counts.invoices} facturas</li></ul><p><strong>Al confirmar se reemplazan los datos actuales de este dispositivo.</strong> La copia anterior quedará guardada aquí para deshacer esta acción.</p><button type="button" className="button-primary" disabled={busy} onClick={() => replace(false)}>Confirmar y cargar copia</button></section>}</Panel></div>{backupAvailable && <div className="section-gap"><Panel title="Deshacer última carga"><p>Recupera la información anterior. Al restaurarla también se guarda la información actual para poder volver atrás.</p>{!restoreExpected ? <button type="button" className="button-secondary" disabled={busy} onClick={() => setRestoreExpected(JSON.stringify(local))}>Revisar restauración</button> : <><p>Se reemplazará la información actual por la copia anterior.</p><button type="button" className="button-primary" disabled={busy} onClick={() => replace(true)}>Confirmar restauración</button><button type="button" className="button-secondary" onClick={() => setRestoreExpected('')}>Cancelar</button></>}</Panel></div>}{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}<p className="muted-note">La copia para deshacer vive en este dispositivo: conserva también un ZIP externo, especialmente antes de desinstalar la aplicación.</p></>
}

function OfflineAssistant({ local, keyRef, onRegister, onSaveCatalog, onSaveProduct }) {
  const [status, setStatus] = useState('not_configured'), [checking, setChecking] = useState(false), [consent, setConsent] = useState(false), [share, setShare] = useState(false), [messages, setMessages] = useState([]), [pending, setPending] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const monitor = useRef(null)
  useEffect(() => {
    let active = true
    const instance = createGeminiMonitor({ isOnline: () => navigator.onLine, probe: async () => { const { probeLocalGemini } = await import('./local-gemini'); return probeLocalGemini(keyRef.current) }, onStatus: value => { if (active) setStatus(value) }, onChecking: value => { if (active) setChecking(value) }, onAvailable: () => {} })
    monitor.current = instance
    const online = () => instance.check(), offline = () => { instance.offline(); setPending(null) }
    window.addEventListener('online', online); window.addEventListener('offline', offline)
    ;(async () => {
      try {
        if (!keyRef.current) {
          const savedKey = await geminiVault()?.read() || ''
          if (active && !keyRef.current) keyRef.current = savedKey
        }
      }
      catch { if (active) setError('No se pudo leer la configuración protegida de Gemini.') }
      if (active) instance.check()
    })()
    return () => { active = false; instance.stop(); monitor.current = null; window.removeEventListener('online', online); window.removeEventListener('offline', offline) }
  }, [keyRef])
  async function configure(event) {
    event.preventDefault(); const form = event.currentTarget, key = vals(form).key.trim()
    if (key.length < 10 || key.length > 500 || /\s/.test(key)) { setError('Revisa la clave de Gemini.'); return }
    try { await geminiVault()?.write(key); keyRef.current = key; form.reset(); setError(''); monitor.current?.check() }
    catch { setError('No se pudo guardar la configuración protegida de Gemini.') }
  }
  async function removeKey() {
    try { await geminiVault()?.remove(); keyRef.current = ''; setStatus('not_configured'); setPending(null); setError('') }
    catch { setError('No se pudo quitar la configuración protegida de Gemini.') }
  }
  async function ask(event) {
    event.preventDefault(); const form = event.currentTarget, question = vals(form).query.trim()
    if (!consent) { setError('Confirma que deseas enviar la consulta a Google.'); return }
    if (status !== 'connected') { setError('Gemini no está disponible. Comprueba la conexión y la clave.'); return }
    setBusy(true); setError(''); setPending(null); setMessages(current => [...current, { role: 'Tú', text: question }]); form.reset()
    try {
      const { askLocalGemini } = await import('./local-gemini')
      const inventory = share ? { productos: local.products.slice(0, 100).map(p => ({ codigo: p.code, nombre: p.name, presentacion: p.unit, existencia: p.stock, minimo: p.minimum, ubicaciones: p.stocks.map(s => ({ nombre: local.locations.find(l => l.id === s.locationId)?.name, cantidad: s.quantity })) })), ubicaciones: local.locations.map(l => l.name), categorias: local.categories.map(c => c.name), limitado: local.products.length > 100 } : undefined
      const result = await askLocalGemini(keyRef.current, question, { inventory, history: messages.slice(-12) })
      if (result.proposal) {
        const requestId = uid(), action = prepareAssistantAction(result.proposal, local, requestId)
        if (action.error) setMessages(current => [...current, { role: 'Asistente', text: action.error }])
        else { setPending({ proposal: result.proposal, requestId, action }); setMessages(current => [...current, { role: 'Asistente', text: result.answer }]) }
      } else setMessages(current => [...current, { role: 'Asistente', text: result.answer }])
    } catch (e) { setError(e.message); setStatus(navigator.onLine ? 'unavailable' : 'offline') } finally { setBusy(false) }
  }
  async function confirm() {
    if (!pending) return
    const action = prepareAssistantAction(pending.proposal, local, pending.requestId)
    if (action.error) { setError(action.error); setPending(null); return }
    setBusy(true); setError('')
    try {
      if (action.path === '/movements') await onRegister(action.body)
      else if (action.path === '/products') await onSaveProduct(action.body)
      else if (['/locations', '/categories', '/suppliers'].includes(action.path)) await onSaveCatalog(action.path.slice(1), action.body)
      else throw new Error('Operación no disponible.')
      setMessages(current => [...current, { role: 'Sistema', text: `${action.title}: guardado en este dispositivo.` }]); setPending(null)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <><div className="page-heading"><div><h1>Asistente</h1><p>Consulta y prepara operaciones para revisar.</p></div></div><Panel title="Gemini"><div className="gemini-connection" role="status"><span className={`gemini-dot ${status === 'connected' ? 'is-connected' : ''}`} aria-hidden="true" /><span>{({ not_configured: 'Falta configurar la clave', checking: 'Comprobando conexión…', connected: 'Gemini disponible', offline: 'Sin Internet', unavailable: 'Gemini no disponible' })[status] || status}</span><button type="button" className="button-secondary" disabled={checking} onClick={() => monitor.current?.check()}>Comprobar conexión</button></div><details className="section-gap"><summary className="button-secondary">Configurar clave en este dispositivo</summary><form onSubmit={configure}><Field label="Clave API de Gemini"><input name="key" type="password" autoComplete="off" required /></Field><p className="muted-note">La clave se conserva solo mientras la aplicación permanece abierta. No se incluye en el ZIP.</p><div className="form-actions"><Submit>Usar clave</Submit><button type="button" className="button-secondary" onClick={removeKey}>Quitar clave</button></div></form></details><label className="report-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Acepto enviar mis consultas a Google para obtener respuestas.</label><label className="report-check"><input type="checkbox" checked={share} onChange={event => setShare(event.target.checked)} /> Incluir datos del inventario en mis consultas (hasta 100 productos).</label>{messages.length > 0 && <div className="assistant-messages">{messages.map((message, index) => <p key={index}><strong>{message.role}:</strong> {message.text}</p>)}</div>}<form onSubmit={ask}><Field label="Consulta"><input name="query" maxLength="4000" required placeholder="Escribe tu consulta" /></Field><div className="form-actions"><button className="button-primary" disabled={busy || status !== 'connected'}>Enviar consulta</button></div></form>{pending && <section className="transfer-preview"><h3>{pending.action.title}</h3><ul>{pending.action.details.map(detail => <li key={detail}>{detail}</li>)}</ul><p>Revisa los datos; solo se guardarán si confirmas.</p><button type="button" className="button-primary" disabled={busy} onClick={confirm}>Confirmar y guardar</button><button type="button" className="button-secondary" onClick={() => setPending(null)}>Cancelar</button></section>}{error && <p className="notice error" role="alert">{error}</p>}</Panel></>
}

function OfflineWorkspace({ view, state, geminiKey, onRegister, onSaveCatalog, onSaveObservation, onSaveProduct, onSaveInvoice, onHasTransferBackup, onReplaceTransfer, onRetry, setView }) {
  const [productId, setProductId] = useState(''), [locationId, setLocationId] = useState(''), [type, setType] = useState('ENTRY'), [requestId, setRequestId] = useState(uid)
  const [saving, setSaving] = useState(false), [feedback, setFeedback] = useState(''), [problem, setProblem] = useState('')
  const local = state.local, products = local?.products.filter(item => item.active) || [], locations = local?.locations.filter(item => item.active) || []
  const selected = products.find(item => String(item.id) === productId)
  const stock = selected?.stocks.find(item => String(item.locationId) === locationId)?.quantity ?? '0'
  const conflict = local?.pending.find(item => item.status === 'rejected')
  const [localCountKey, setLocalCountKey] = useState(uid)
  async function saveObservation(kind, payload, finish) {
    setSaving(true); setProblem(''); setFeedback('')
    try { const result = await onSaveObservation(kind, payload); finish(result); setFeedback('Guardado en este dispositivo.') }
    catch (error) { setProblem(error.message) } finally { setSaving(false) }
  }
  async function downloadLocal(format) {
    setSaving(true); setProblem(''); setFeedback('')
    try {
      const reports = await import('./local-reports')
      const blob = await (format === 'pdf' ? reports.createLocalPdf(local) : format === 'xlsx' ? reports.createLocalWorkbook(local) : reports.createLocalCsv(local))
      const { deliverFile } = await import('./deliver-file')
      await deliverFile(blob, `inventario-rancho-grande.${format}`)
      setFeedback('Reporte preparado en este dispositivo.')
    } catch (error) { setProblem(error.message) } finally { setSaving(false) }
  }
  async function save(event) {
    event.preventDefault(); const form = event.currentTarget; const values = vals(form)
    setSaving(true); setProblem(''); setFeedback('')
    try { await onRegister({ requestId, productId: Number(productId), locationId: Number(locationId), type, quantity: normalizeQuantity(values.quantity), note: values.note }); setRequestId(uid()); form.reset(); setFeedback('Movimiento guardado en este dispositivo.') }
    catch (error) { setProblem(error.message) } finally { setSaving(false) }
  }
  if (state.phase === 'preparing') return <Empty>Preparando la copia del inventario…</Empty>
  if (!local) return <><div className="page-heading"><div><h1>Inventario local no disponible</h1><p>{state.reason || 'Conéctate e inicia sesión para preparar la primera copia.'}</p></div></div><button type="button" className="button-secondary" onClick={onRetry}>Volver a intentar</button></>
  if (view === 'assistant') return <OfflineAssistant local={local} keyRef={geminiKey} onRegister={onRegister} onSaveCatalog={onSaveCatalog} onSaveProduct={onSaveProduct} />
  if (view === 'transfer') return <OfflineTransfer local={local} hasBackup={onHasTransferBackup} onReplace={onReplaceTransfer} />
  if (view === 'dashboard') {
    const allProducts = local.products, allLocations = local.locations
    const movements = local.movements.map(movement => ({ ...movement, id: movement.id || movement.requestId, product: allProducts.find(product => product.id === movement.productId) || { name: 'Producto', unit: '' }, location: allLocations.find(location => location.id === movement.locationId) || { name: 'Ubicación' } })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100)
    const data = { movements, summary: { products: products.length, lowStock: products.filter(product => Number(product.stock) <= Number(product.minimum)).length, inventoryCost: products.reduce((sum, product) => sum + Number(product.stock) * Number(product.cost || 0), 0) } }
    return <><p className="notice">Datos guardados en este dispositivo.</p><Dashboard data={data} products={allProducts} locations={locations} setView={setView} /></>
  }
  if (view === 'invoices') return <><div className="page-heading"><div><h1>Facturas</h1><p>Registros guardados en este dispositivo.</p></div></div>{!local.historyReady ? <p className="notice error">La copia local todavía no incluye el historial completo.</p> : <OfflineInvoices local={local} onSave={onSaveInvoice} />}</>
  if (view === 'reports') return <><div className="page-heading"><div><h1>Reporte de inventario local</h1><p>Información disponible en este dispositivo.</p></div></div><Panel title="Resumen"><p>{products.length} productos activos · {products.filter(p => Number(p.stock) <= Number(p.minimum)).length} con existencia baja o agotada</p><div className="form-actions"><button type="button" className="button-primary" disabled={saving} onClick={() => downloadLocal('pdf')}>Descargar PDF</button><button type="button" className="button-secondary" disabled={saving || !local.historyReady || !local.movementsReady || !local.catalogsReady} onClick={() => downloadLocal('xlsx')}>Descargar Excel</button><button type="button" className="button-secondary" disabled={saving} onClick={() => downloadLocal('csv')}>Descargar CSV</button></div>{(!local.historyReady || !local.movementsReady || !local.catalogsReady) && <p className="notice">El Excel completo requiere una copia con todos los catálogos e historiales.</p>}{problem && <p className="notice error" role="alert">{problem}</p>}{feedback && <p className="notice success" role="status">{feedback}</p>}</Panel><div className="section-gap"><Table columns={['Código', 'Producto', 'Presentación', 'Existencia', 'Mínimo', 'Costo', 'Precio']}>{products.map(p => <tr key={p.id}><td>{p.code}</td><td>{p.name}</td><td>{p.unit}</td><td>{amount(p.stock)}</td><td>{amount(p.minimum)}</td><td>{amount(p.cost)}</td><td>{amount(p.price)}</td></tr>)}</Table></div></>
  if (view === 'counts') return <><div className="page-heading"><div><h1>Revisar inventario</h1><p>Las revisiones y conteos no cambian las existencias.</p></div></div><p className="notice">Los cambios se guardan en este dispositivo.</p>{!local.historyReady ? <p className="notice error">Esta copia todavía no incluye el historial completo. Actualiza el backend y prepara una copia nueva antes de usar esta sección.</p> : <><Panel title="Nueva revisión">{products.length && locations.length ? <InventoryReviewForm products={products} locations={locations} onSave={(payload, finish) => saveObservation('reviews', payload, finish)} /> : <Empty>Primero agrega productos y ubicaciones.</Empty>}</Panel>{problem && <p className="notice error" role="alert">{problem}</p>}{feedback && <p className="notice success" role="status">{feedback}</p>}<div className="section-gap"><Panel title="Revisiones guardadas">{local.reviews.length ? <ReviewHistory reviews={local.reviews.slice().sort((a, b) => b.id - a.id)} /> : <Empty />}</Panel></div><details className="section-gap"><summary className="button-secondary">Conteo completo</summary><Panel title="Contar existencias">{products.length && locations.length ? <CountForm products={products} locations={locations} onSave={(items, reset) => saveObservation('counts', { requestId: localCountKey, items }, () => { setLocalCountKey(uid()); reset() })} /> : <Empty>Primero agrega productos y ubicaciones.</Empty>}{local.counts.map(c => <p key={c.id}>Conteo #{c.id} · {date(c.createdAt)} · {c.items.length} cantidades</p>)}</Panel></details></>}</>
  if (['suppliers', 'locations'].includes(view)) return <><div className="page-heading"><div><h1>{view === 'suppliers' ? 'Proveedores' : 'Ubicaciones'}</h1><p>Datos guardados en este dispositivo.</p></div></div><p className="notice">Los cambios se guardan en este dispositivo.</p>{local.catalogsReady ? <OfflineCatalog key={view} kind={view} items={local[view]} onSave={onSaveCatalog} /> : <p className="notice error">La copia local todavía no incluye los catálogos. Actualiza el backend y vuelve a iniciar con conexión antes de usarlos.</p>}</>
  if (!['dashboard', 'inventory', 'movements'].includes(view)) return <><div className="page-heading"><div><h1>No disponible sin servidor</h1><p>La copia local permite consultar el inventario y guardar movimientos locales.</p></div></div><Panel title={view === 'transfer' ? 'Pasar datos' : 'Esta sección necesita conexión'}><p>{view === 'transfer' ? 'El ZIP completo todavía necesita conexión con el servidor. Los movimientos locales permanecen en este dispositivo.' : 'Esta función todavía no está disponible en la copia local.'}</p><div className="form-actions"><button type="button" className="button-secondary" onClick={() => setView('inventory')}>Ver inventario local</button><button type="button" className="button-primary" onClick={() => setView('movements')}>Ver movimientos locales</button></div></Panel></>
  return <><div className={`offline-banner ${conflict ? 'offline-banner-conflict' : ''}`} role="status"><div><strong>{conflict ? 'Hay un movimiento que necesita revisión' : 'Trabajando con la copia de este dispositivo'}</strong><p>{state.reason} {local.pending.length} {local.pending.length === 1 ? 'movimiento local' : 'movimientos locales'}.</p><small>Última copia del servidor: {date(local.updatedAt)}. Los cambios no se envían automáticamente.</small></div><button type="button" className="button-secondary" onClick={onRetry}>Comprobar conexión</button></div>
    {conflict && <p className="notice error">{conflict.error} El movimiento y los siguientes siguen guardados aquí. No registres más cambios hasta revisarlos.</p>}
    {view === 'inventory' && local.catalogsReady && <details><summary className="button-secondary">Administrar categorías locales</summary><p className="notice">Puedes pasar los datos desde la sección Pasar datos.</p><OfflineCatalog kind="categories" items={local.categories} onSave={onSaveCatalog} /></details>}
    {view === 'inventory' && local.catalogsReady && <details><summary className="button-secondary">Administrar productos locales</summary><OfflineProducts local={local} onSave={onSaveProduct} /></details>}
    {view === 'movements' && <details className="section-gap"><summary className="button-secondary">Ver historial guardado en este dispositivo</summary>{!local.movementsReady && <p className="notice">La copia anterior no incluye el historial completo de movimientos.</p>}{local.movements.length ? <Table columns={['Fecha', 'Tipo', 'Producto', 'Ubicación', 'Cantidad']}>{local.movements.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(item => <tr key={item.requestId}><td>{date(item.createdAt)}</td><td>{item.type === 'ENTRY' ? 'Entrada' : 'Salida'}</td><td>{local.products.find(product => product.id === item.productId)?.name || 'Producto'}</td><td>{local.locations.find(location => location.id === item.locationId)?.name || 'Ubicación'}</td><td>{amount(item.quantity)}</td></tr>)}</Table> : <Empty>No hay movimientos en esta copia.</Empty>}</details>}
    {view === 'movements' ? <><div className="page-heading"><div><h1>Movimientos</h1><p>Los cambios permanecen en este dispositivo.</p></div></div><Panel title="Registrar movimiento"><form onSubmit={save}><div className="form-grid"><Field label="¿Qué pasó?"><select value={type} onChange={event => setType(event.target.value)}><option value="ENTRY">Entrada: llegaron productos</option><option value="EXIT">Salida: salieron productos</option></select></Field><Field label="Producto"><select required value={productId} onChange={event => setProductId(event.target.value)}><option value="">Selecciona un producto</option>{products.map(item => <option key={item.id} value={item.id}>{item.name} · {item.unit}</option>)}</select></Field><Field label="¿En qué bodega?"><select required value={locationId} onChange={event => setLocationId(event.target.value)}><option value="">Selecciona una bodega</option>{locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Cantidad"><QuantityInput name="quantity" positive required placeholder="Ej. 10" /></Field><Field label="Nota (opcional)"><input name="note" maxLength="500" /></Field></div>{selected && locationId && <p className="movement-stock">La copia de este dispositivo registra <strong>{amount(stock)} {selected.unit}</strong> en esta ubicación.</p>}{problem && <p className="notice error" role="alert">{problem}</p>}{feedback && <p className="notice success" role="status">{feedback}</p>}<div className="form-actions"><button type="submit" className="button-primary" disabled={saving || !!conflict}>{saving ? 'Guardando…' : 'Guardar movimiento'}</button></div></form></Panel><div className="section-gap"><Panel title="Movimientos guardados en este dispositivo">{local.pending.length ? <div className="offline-pending">{local.pending.slice().sort((a, b) => a.sequence - b.sequence).map(item => <article key={item.requestId}><strong>{item.type === 'ENTRY' ? 'Entrada' : 'Salida'} · {products.find(product => product.id === item.productId)?.name || 'Producto'}</strong><span>{amount(item.quantity)} · {locations.find(location => location.id === item.locationId)?.name || 'Ubicación'} · {date(item.createdAt)}</span><span>{item.status === 'rejected' ? 'Necesita revisión' : 'Pendiente'}</span></article>)}</div> : <Empty>No hay movimientos locales.</Empty>}</Panel></div></> : <><div className="page-heading"><div><h1>Inventario en este dispositivo</h1><p>Consulta la última copia y sus cambios locales.</p></div></div>{products.length ? <div className="offline-products">{products.map(product => <article className="panel offline-product" key={product.id}><div><strong>{product.name}</strong><small>{product.code} · {product.unit}</small></div><div className="offline-product-stocks">{locations.map(location => <span key={location.id}>{location.name}: <strong>{amount(product.stocks.find(stockItem => stockItem.locationId === location.id)?.quantity)}</strong></span>)}</div><div>Total: <strong>{amount(product.stock)} {product.unit}</strong></div></article>)}</div> : <Empty>No hay productos activos en la copia.</Empty>}<div className="form-actions"><button type="button" className="button-primary" onClick={() => setView('movements')}>Registrar movimiento</button></div><p className="muted-note">Puedes crear una copia en la sección Pasar datos.</p></>}
  </>
}

function Login({ onLogin }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [showPassword, setShowPassword] = useState(false)
  const [setup, setSetup] = useState(false)
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true)
    const credentials = vals(event.currentTarget)
    try {
      if (setup) {
        if (credentials.password.length < 12 || credentials.password.length > 200) throw new Error('La contraseña debe tener entre 12 y 200 caracteres.')
        if (credentials.password !== credentials.confirmPassword) throw new Error('Las contraseñas no coinciden.')
        const user = { id: 1, email: credentials.email.trim().toLowerCase() }
        const ownerId = `${window.location.origin}|${user.id}|${user.email}`
        const local = await openLocalInventory()
        try { await local.initializeEmpty(ownerId); await rememberLocalAccess(user, credentials.password); await local.finishSetup(ownerId) } finally { local.close() }
        onLogin(`local:${uid()}`, user); return
      }
      let server
      try {
        if (!navigator.onLine || Capacitor.isNativePlatform() || window.location.protocol === 'rag:') throw new Error('Acceso local')
        server = await call('/auth/login', null, { method: 'POST', body: JSON.stringify(credentials), ...(typeof AbortSignal.timeout === 'function' ? { signal: AbortSignal.timeout(5000) } : {}) })
      }
      catch (error) {
        if (error.status) throw error
        const user = await verifyLocalAccess(credentials.email, credentials.password)
        onLogin(`local:${uid()}`, user); return
      }
      await rememberLocalAccess(server.user, credentials.password)
      onLogin(server.token, server.user)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <main className="welcome login-page">
    <div className="login-layout">
      <section className="login-story" aria-label="Rancho Grande">
        <div className="login-story-top"><div className="login-logo-frame"><img src="/rag-byagro-logo.jpeg" alt="RAG byAgro" /></div><span className="login-brand-name">AGRÍCOLA<br />RANCHO GRANDE</span></div>
        <div className="login-story-copy"><span className="login-kicker">TU INVENTARIO, MÁS CERCA</span><p className="login-story-title">El trabajo del campo,<br /><em>en buenas manos.</em></p><p>Productos, bodegas y movimientos en un solo lugar para tu día a día.</p></div>
        <div className="login-landscape" aria-hidden="true"><span /><span /><span /><span /></div>
        <div className="login-story-footer"><span>Gestión de inventario</span><span>RAG / byAgro</span></div>
      </section>
      <section className="login-form-side" aria-labelledby="login-heading">
        <div className="login-form-content">
          <div className="login-intro"><span className="login-overline">RANCHO GRANDE · ACCESO</span><h1 id="login-heading">{setup ? 'Crear acceso local' : 'Bienvenido de nuevo'}</h1><p>{setup ? 'Prepara una instalación vacía en este dispositivo.' : 'Ingresa tus datos para continuar.'}</p></div>
          <form onSubmit={submit} className="login-form">
            <div className="login-field"><label htmlFor="login-email">Correo electrónico</label><div className="login-input"><Mail size={18} aria-hidden="true" /><input id="login-email" name="email" type="email" autoComplete="username" placeholder="tu@correo.com" required /></div></div>
            <div className="login-field"><label htmlFor="login-password">Contraseña</label><div className="login-input"><LockKeyhole size={18} aria-hidden="true" /><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Escribe tu contraseña" required /><button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={showPassword}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
            {setup && <div className="login-field"><label htmlFor="confirm-password">Confirmar contraseña</label><div className="login-input"><LockKeyhole size={18} aria-hidden="true" /><input id="confirm-password" name="confirmPassword" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required /></div><p>Usa al menos 12 caracteres. Este acceso y los datos quedan en este dispositivo.</p></div>}
            {error && <p className="notice error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy}><span>{busy ? 'Preparando…' : setup ? 'Crear acceso' : 'Ingresar a mi cuenta'}</span><ArrowRight size={19} aria-hidden="true" /></button>
          </form>
          <button type="button" className="button-secondary section-gap" onClick={() => { setSetup(value => !value); setError('') }}>{setup ? 'Ya tengo acceso' : 'Crear acceso local nuevo'}</button>
          <p className="login-footer">RAG byAgro <span>·</span> Agrícola Rancho Grande</p>
        </div>
      </section>
    </div>
  </main>
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem('rag_token') || '')
  const [view, setView] = useState('dashboard'), [data, setData] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [search, setSearch] = useState(''), [locationFilter, setLocationFilter] = useState(''), [conversation, setConversation] = useState([]), [mode, setMode] = useState('local'), [consent, setConsent] = useState(false), [shareInventory, setShareInventory] = useState(false), [chatQuery, setChatQuery] = useState('')
  const [geminiStatus, setGeminiStatus] = useState('unknown'), [checkingGemini, setCheckingGemini] = useState(false), [pendingAction, setPendingAction] = useState(null)
  const geminiMonitor = useRef(null), autoGemini = useRef(true), localGeminiKey = useRef('')
  const [movementKey, setMovementKey] = useState(uid), [countKey, setCountKey] = useState(uid), [invoiceKey, setInvoiceKey] = useState(uid)
  const [movementType, setMovementType] = useState('ENTRY'), [movementProduct, setMovementProduct] = useState(''), [movementLocation, setMovementLocation] = useState('')
  const [productCategory, setProductCategory] = useState(''), [createdProduct, setCreatedProduct] = useState(null)
  const [editingProduct, setEditingProduct] = useState(null)
  const [editingSupplier, setEditingSupplier] = useState(null), [editingLocation, setEditingLocation] = useState(null)
  const [reportLocation, setReportLocation] = useState(''), [reportLowStock, setReportLowStock] = useState(false)
  const [menuCollapsed, setMenuCollapsed] = useState(false)
  const [invoiceKind, setInvoiceKind] = useState('DRAFT'), [invoiceLines, setInvoiceLines] = useState(() => [uid()])
  const [transferFile, setTransferFile] = useState(null), [transferPreview, setTransferPreview] = useState(null), transferInput = useRef(null)
  const logout = useCallback(() => { sessionStorage.removeItem('rag_token'); sessionStorage.removeItem('rag_offline_user'); localGeminiKey.current = ''; setToken(''); setData(null); setConversation([]); setPendingAction(null); setGeminiStatus('unknown'); setConsent(false); setShareInventory(false) }, [])
  const offline = useOfflineInventory(token, call)
  const load = useCallback(async () => {
    if (!token) return
    try {
      const [products, locations, categories, suppliers, movements, counts, summary, invoices, reviews] = await Promise.all(['/products', '/locations', '/categories', '/suppliers', '/movements', '/inventory-counts', '/reports/summary', '/invoices', '/inventory-reviews'].map(path => call(path, token)))
      setData({ products, locations, categories, suppliers, movements, counts, summary, invoices, reviews }); setError('')
    } catch (e) { if (e.status === 401) setError('La sesión venció. Los cambios locales siguen guardados en este dispositivo.'); else setError(`No se pudieron cargar los datos: ${e.message}`) }
  }, [token])
  useEffect(() => { if (['online', 'server-only'].includes(offline.phase)) load() }, [offline.phase, load])
  useEffect(() => {
    if (!token || view !== 'assistant' || !['online', 'server-only'].includes(offline.phase)) return
    autoGemini.current = true
    const monitor = createGeminiMonitor({
      isOnline: () => navigator.onLine,
      probe: () => call('/assistant/gemini/status', token),
      onStatus: status => { setGeminiStatus(status); if (['offline', 'unavailable', 'not_configured'].includes(status)) { setMode('local'); setPendingAction(null) } },
      onChecking: setCheckingGemini,
      onAvailable: () => { if (autoGemini.current) setMode('gemini') },
    })
    geminiMonitor.current = monitor
    const handleOffline = () => { autoGemini.current = true; monitor.offline(); setMode('local'); setPendingAction(null) }
    const handleOnline = () => { autoGemini.current = true; monitor.check() }
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    monitor.check()
    return () => { monitor.stop(); geminiMonitor.current = null; window.removeEventListener('offline', handleOffline); window.removeEventListener('online', handleOnline) }
  }, [token, view, offline.phase])
  useEffect(() => { if (editingProduct) document.getElementById('product-edit')?.scrollIntoView({ block: 'start' }) }, [editingProduct])
  useEffect(() => { if (editingSupplier) document.getElementById('supplier-form')?.scrollIntoView({ block: 'start' }) }, [editingSupplier])
  useEffect(() => { if (editingLocation) document.getElementById('location-form')?.scrollIntoView({ block: 'start' }) }, [editingLocation])
  const run = async (fn, text) => { setBusy(true); setError(''); setMessage(''); try { await fn(); await load(); await offline.refresh(true); setMessage(text) } catch (e) { setError(e.message) } finally { setBusy(false) } }
  const submit = (path, makeBody, done) => async event => {
    event.preventDefault(); const form = event.currentTarget
    await run(async () => { await post(path, token, makeBody(vals(form), form)); form.reset(); done?.() }, 'Guardado correctamente.')
  }
  const reportLocationId = data?.locations.some(location => location.active && String(location.id) === reportLocation) ? reportLocation : ''
  async function download(format) {
    const params = new URLSearchParams()
    if (format === 'pdf' && reportLocationId) params.set('locationId', reportLocationId)
    if (format === 'pdf' && reportLowStock) params.set('lowStock', 'true')
    const suffix = params.size ? `?${params}` : ''
    await run(async () => { const blob = await call(`/reports/inventory.${format}${suffix}`, token, { binary: true }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `inventario-rancho-grande.${format}`; link.click(); URL.revokeObjectURL(url) }, `${format.toUpperCase()} descargado.`)
  }
  async function exportTransfer() {
    await run(async () => { const blob = await call('/transfer/export', token, { binary: true }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `rancho-grande-traspaso-${new Date().toISOString().slice(0, 10)}.zip`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }, 'Archivo creado. Guárdalo en un lugar seguro.')
  }
  async function uploadTransfer(action) {
    if (!transferFile || busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      const response = await fetch(`${API}/transfer/${action}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/zip' }, body: transferFile })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || `Error ${response.status}`)
      if (action === 'preview') setTransferPreview(result)
      else { setTransferFile(null); setTransferPreview(null); if (transferInput.current) transferInput.current.value = ''; await load(); setMessage('Datos cargados correctamente.'); }
    } catch (e) { setError(e.message); if (action === 'preview') setTransferPreview(null) } finally { setBusy(false) }
  }
  async function ask(event) {
    event.preventDefault(); const form = event.currentTarget; const query = vals(form).query?.trim(); if (!query) return
    if (mode === 'gemini' && !consent) { setError('Confirma el envío de la consulta a Google.'); return }
    setBusy(true); setError(''); setPendingAction(null); setConversation(c => [...c, { role: 'Tú', text: query, mode }]); setChatQuery('')
    try {
      const history = conversation.filter(item => item.mode === 'gemini' && ['Tú', 'Gemini'].includes(item.role)).slice(-12).map(item => ({ role: item.role === 'Tú' ? 'user' : 'assistant', text: item.text.slice(0, 1000) }))
      const result = await post(mode === 'gemini' ? '/assistant/gemini' : '/assistant/query', token, { query, ...(mode === 'gemini' ? { includeInventory: shareInventory, history } : {}) })
      const details = result.products?.map(p => `${p.name}: ${p.stock} ${p.unit}`).join('\n') || result.movements?.map(m => `${costaRicaDate(m.createdAt)} · ${m.type === 'ENTRY' ? 'Entrada' : 'Salida'} · ${m.product.name}: ${m.quantity} ${m.product.unit} · ${m.location.name}`).join('\n')
      let responseText = [result.message, details].filter(Boolean).join('\n')
      if (mode === 'gemini') setGeminiStatus('connected')
      if (result.proposal) { const action = prepareAssistantAction(result.proposal, data, uid()); if (action.error) responseText = action.error; else { setPendingAction(action); responseText = 'Preparé esta operación. Revisa los datos antes de confirmar.' } }
      setConversation(c => [...c, { role: mode === 'gemini' ? 'Gemini' : 'Asistente local', text: responseText, mode }])
    } catch (e) { if (mode === 'gemini' && (!e.status || e.status >= 500)) setGeminiStatus(navigator.onLine ? 'unavailable' : 'offline'); setConversation(c => [...c, { role: 'Asistente', text: e.message, mode }]) } finally { setBusy(false) }
  }
  async function confirmAssistantAction() {
    if (!pendingAction || busy) return
    setBusy(true)
    try {
      await post(pendingAction.path, token, pendingAction.body)
      setConversation(c => [...c, { role: 'Sistema', text: `${pendingAction.title}: guardado correctamente.`, mode: 'gemini' }])
      setPendingAction(null)
      await load()
      await offline.refresh(true)
    } catch (e) {
      setConversation(c => [...c, { role: 'Sistema', text: `No se guardó: ${e.message}`, mode: 'gemini' }])
    } finally {
      setBusy(false)
    }
  }
  if (!token) return <Login onLogin={(value, user) => { sessionStorage.setItem('rag_token', value); sessionStorage.setItem('rag_offline_user', JSON.stringify({ id: user.id, email: user.email })); setToken(value) }} />
  const products = data?.products || [], locations = data?.locations.filter(l => l.active) || [], categories = data?.categories || [], suppliers = data?.suppliers || []
  const visible = products.filter(p => `${p.name} ${p.code}`.toLowerCase().includes(search.toLowerCase()) && (!locationFilter || p.stocks.some(s => String(s.locationId) === locationFilter && Number(s.quantity) > 0)))
  const title = nav.find(n => n.id === view)?.label
  const selectedProduct = products.find(p => String(p.id) === movementProduct)
  const selectedLocation = locations.find(l => String(l.id) === movementLocation)
  const selectedStock = selectedProduct?.stocks.find(s => String(s.locationId) === movementLocation)?.quantity ?? 0
  const toggleProduct = product => run(async () => { await patch(`/products/${product.id}`, token, { active: !product.active }); if (editingProduct?.id === product.id) setEditingProduct(null) }, product.active ? 'Producto desactivado. Su historial se conserva.' : 'Producto reactivado.')
  const saveProduct = changes => run(async () => { await patch(`/products/${editingProduct.id}`, token, changes); setEditingProduct(null) }, 'Cambios guardados.')
  const toggleSupplier = supplier => run(async () => { await patch(`/suppliers/${supplier.id}`, token, { active: !supplier.active }); if (editingSupplier?.id === supplier.id) setEditingSupplier(null) }, supplier.active ? 'Proveedor desactivado. Sus registros se conservan.' : 'Proveedor reactivado.')
  const toggleLocation = location => run(async () => { await patch(`/locations/${location.id}`, token, { active: !location.active }); if (editingLocation?.id === location.id) setEditingLocation(null) }, location.active ? 'Ubicación desactivada. Su historial se conserva.' : 'Ubicación reactivada.')
  function content() {
    if (!['online', 'server-only'].includes(offline.phase)) return <OfflineWorkspace view={view} state={offline} geminiKey={localGeminiKey} onRegister={offline.register} onSaveCatalog={offline.saveCatalog} onSaveObservation={offline.saveObservation} onSaveProduct={offline.saveProduct} onSaveInvoice={offline.saveInvoice} onHasTransferBackup={offline.hasTransferBackup} onReplaceTransfer={offline.replaceTransfer} onRetry={() => offline.refresh(true)} setView={setView} />
    if (!data) return <Empty>Cargando información…</Empty>
    if (view === 'dashboard') return <Dashboard data={data} products={products} locations={locations} setView={setView} />
    if (view === 'transfer') return <><div className="page-heading"><div><h1>Pasar datos</h1><p>Guarda la información de Rancho Grande para cargarla en otra instalación.</p></div></div><div className="transfer-grid"><Panel title="1. Crear archivo"><p className="inventory-step-help">Descarga un ZIP con productos, proveedores, ubicaciones, existencias, movimientos, conteos y facturas.</p><p className="muted-note">El archivo contiene información del negocio. La cuenta y la clave de Gemini no se incluyen.</p><button type="button" className="button-primary transfer-button" onClick={exportTransfer}><Download size={18} aria-hidden="true" /> Descargar archivo</button></Panel><Panel title="2. Cargar archivo"><p className="inventory-step-help">En la otra instalación, inicia sesión, selecciona el ZIP y revisa su contenido antes de cargarlo.</p><p className="muted-note">Solo se puede cargar en una base sin datos comerciales. La cuenta de destino se conserva. Esto no combina cambios de dos dispositivos.</p><Field label="Archivo ZIP de Rancho Grande"><input type="file" accept=".zip,application/zip" ref={transferInput} onChange={event => { const file = event.target.files?.[0] || null; setTransferFile(file); setTransferPreview(null); setError(''); setMessage('') }} /></Field><button type="button" className="button-secondary transfer-button" disabled={!transferFile || busy} onClick={() => uploadTransfer('preview')}><Upload size={18} aria-hidden="true" /> Revisar archivo</button>{transferPreview && <section className="transfer-preview" aria-live="polite"><h3>Contenido del archivo</h3><p>Creado: {date(transferPreview.exportedAt)}</p><ul><li>{transferPreview.counts.Product} productos</li><li>{transferPreview.counts.Category} categorías y {transferPreview.counts.Supplier} proveedores</li><li>{transferPreview.counts.Location} ubicaciones y {transferPreview.counts.ProductStock} existencias por ubicación</li><li>{transferPreview.counts.Movement} movimientos</li><li>{transferPreview.counts.InventoryCount} conteos y {transferPreview.counts.InventoryReview} revisiones</li><li>{transferPreview.counts.Invoice} facturas</li></ul>{transferPreview.destinationEmpty ? <><p>La base de destino está vacía. Comprueba la información antes de continuar.</p><button type="button" className="button-primary" disabled={busy} onClick={() => uploadTransfer('import')}>Confirmar y cargar datos</button></> : <p className="notice error">Esta instalación ya tiene datos comerciales. No se pueden reemplazar ni combinar con este archivo.</p>}</section>}</Panel></div><p className="muted-note section-gap">El ZIP traslada una copia en un momento concreto; no sincroniza cambios posteriores. Para usarlo en otro dispositivo, ese dispositivo debe tener una instalación compatible de la aplicación y su base de datos.</p></>
    if (view === 'inventory') return <>
      <div className="page-heading"><div><h1>Inventario</h1><p>Consulta cuántos productos hay en cada bodega.</p></div></div>
      <p className="inventory-guidance">Para empezar: crea una categoría, guarda el producto y luego registra una <strong>entrada</strong> con las cantidades que hay en cada bodega.</p>
      {!locations.length && <div className="inventory-setup"><p>Antes de registrar cantidades, agrega las bodegas donde guardas los productos.</p><button type="button" className="button-secondary" onClick={() => setView('locations')}>Ir a ubicaciones</button></div>}
      {createdProduct && <div className="inventory-next" role="status"><div><strong>Producto guardado: {createdProduct.name}</strong><p>Su cantidad inicial es cero. Registra una entrada por cada bodega donde haya unidades.</p></div><button type="button" className="button-primary" onClick={() => { if (!locations.length) { setView('locations'); return } setMovementType('ENTRY'); setMovementProduct(String(createdProduct.id)); setMovementLocation(''); setCreatedProduct(null); setView('movements'); setMessage('') }}>{locations.length ? 'Registrar entrada' : 'Agregar bodegas primero'}</button></div>}
      <details className="inventory-add" open={!products.length || undefined}><summary className="button-secondary">Agregar producto o categoría</summary><div className="inventory-steps section-gap"><Panel title="1. Categoría"><p className="inventory-step-help">Agrupa productos parecidos, por ejemplo: fertilizantes. Si ya existe, continúa al siguiente paso.</p><form onSubmit={async event => { event.preventDefault(); const form = event.currentTarget; const name = vals(form).name; await run(async () => { const category = await post('/categories', token, { name }); setProductCategory(String(category.id)); form.reset() }, 'Categoría guardada y seleccionada para el producto.') }}><Field label="Nombre de la categoría"><input name="name" placeholder="Ej. fertilizantes" required /></Field><div className="form-actions"><Submit>Guardar categoría</Submit></div></form></Panel><Panel title="2. Producto"><p className="inventory-step-help">Guarda los datos del producto. Podrás indicar las cantidades en el siguiente paso.</p><form onSubmit={async event => { event.preventDefault(); const form = event.currentTarget; const v = vals(form); await run(async () => { const product = await post('/products', token, { ...v, minimum: normalizeQuantity(v.minimum), categoryId: Number(v.categoryId), supplierId: v.supplierId ? Number(v.supplierId) : null }); setCreatedProduct(product); form.reset(); setProductCategory('') }, 'Producto guardado. Ahora puedes registrar sus cantidades.') }}><div className="form-grid"><Field label="Código"><input name="code" placeholder="Ej. FERT-001" required /></Field><Field label="Nombre"><input name="name" placeholder="Ej. fertilizante" required /></Field><Field label="Presentación"><input name="unit" placeholder="Ej. saco de 25 kg" required /></Field><Field label="Categoría"><select name="categoryId" required value={productCategory} onChange={e => setProductCategory(e.target.value)}><option value="">{categories.length ? 'Selecciona una categoría' : 'Primero guarda una categoría'}</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Proveedor (opcional)"><select name="supplierId"><option value="">Sin proveedor</option>{suppliers.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field><Field label="Existencia mínima"><QuantityInput name="minimum" defaultValue="0" required /></Field><Field label="Costo"><input name="cost" type="number" min="0" step="0.01" defaultValue="0" required /></Field><Field label="Precio"><input name="price" type="number" min="0" step="0.01" defaultValue="0" required /></Field></div><p className="muted-note">El mínimo ayuda a identificar productos con pocas existencias. Para cantidades decimales puedes usar coma o punto. El costo y el precio son por la presentación indicada.</p><div className="form-actions"><Submit>Guardar producto</Submit></div></form></Panel></div></details>
      <div className="inventory-list-heading"><h2>Productos registrados</h2><p>Busca un producto o filtra por bodega.</p></div><div className="toolbar"><input className="field-control" aria-label="Buscar producto" placeholder="Buscar por nombre o código" value={search} onChange={e => setSearch(e.target.value)} /><select className="field-control" aria-label="Ubicación" value={locationFilter} onChange={e => setLocationFilter(e.target.value)}><option value="">Todas las ubicaciones</option>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div><div className="inventory-table"><Table columns={['Código', 'Producto', 'Presentación', ...locations.map(l => l.name), 'Total', 'Estado', 'Acciones']}>{visible.map(p => <tr key={p.id}><td>{p.code}</td><td><strong>{p.name}</strong></td><td>{p.unit}</td>{locations.map(l => <td key={l.id}>{amount(p.stocks.find(s => s.locationId === l.id)?.quantity)}</td>)}<td>{amount(p.stock)}</td><td><span className={`tag ${p.active ? p.status : 'inactive'}`}>{!p.active ? 'Inactivo' : p.status === 'empty' ? 'Agotado' : p.status === 'low' ? 'Bajo stock' : 'Disponible'}</span></td><td><ProductActions product={p} onEdit={setEditingProduct} onToggle={toggleProduct} /></td></tr>)}</Table></div>{!visible.length && <Empty>{products.length ? 'No hay productos con esos filtros.' : 'Todavía no hay productos. Agrega el primero arriba.'}</Empty>}<div className="inventory-mobile-list">{visible.map(p => <article className="inventory-product panel" key={p.id}><div className="inventory-product-head"><div><strong>{p.name}</strong><p>{p.code} - {p.unit}</p></div><span className={`tag ${p.active ? p.status : 'inactive'}`}>{!p.active ? 'Inactivo' : p.status === 'empty' ? 'Agotado' : p.status === 'low' ? 'Bajo stock' : 'Disponible'}</span></div><ProductActions product={p} onEdit={setEditingProduct} onToggle={toggleProduct} /><div className="inventory-product-stocks">{locations.map(l => <div key={l.id}><span>{l.name}</span><strong>{amount(p.stocks.find(s => s.locationId === l.id)?.quantity)}</strong></div>)}</div><div className="inventory-product-total"><span>Total</span><strong>{amount(p.stock)} {p.unit}</strong></div></article>)}</div>
      {editingProduct && <ProductEdit key={editingProduct.id} product={editingProduct} categories={categories} suppliers={suppliers} onSave={saveProduct} onCancel={() => setEditingProduct(null)} />}
    </>
    if (view === 'movements') return <><div className="page-heading"><div><h1>Movimientos</h1><p>Registra cuándo entran o salen productos de una bodega.</p></div></div><Panel title="Registrar un movimiento"><p className="movement-intro">Elige el producto, la bodega y la cantidad. Cada movimiento queda guardado en el historial.</p><form onSubmit={submit('/movements', v => ({ ...v, quantity: normalizeQuantity(v.quantity), requestId: movementKey, productId: Number(v.productId), locationId: Number(v.locationId) }), () => { setMovementKey(uid()); setMovementLocation('') })}><div className="form-grid"><Field label="¿Qué pasó?"><select name="type" value={movementType} onChange={e => setMovementType(e.target.value)}><option value="ENTRY">Entrada: llegaron productos</option><option value="EXIT">Salida: salieron productos</option></select></Field><Field label="Producto"><select name="productId" required value={movementProduct} onChange={e => setMovementProduct(e.target.value)}><option value="">Selecciona un producto</option>{products.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name} · {p.unit}</option>)}</select></Field><Field label="¿En qué bodega?"><select name="locationId" required value={movementLocation} onChange={e => setMovementLocation(e.target.value)}><option value="">Selecciona una bodega</option>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field><Field label="Cantidad"><QuantityInput name="quantity" positive placeholder="Ej. 10" required /></Field><Field label="Nota (opcional)"><input name="note" maxLength="500" placeholder="Ej. entrega a cliente" /></Field></div>{selectedProduct && selectedLocation && <p className="movement-stock" role="status">En <strong>{selectedLocation.name}</strong> hay actualmente <strong>{amount(selectedStock)} {selectedProduct.unit}</strong>. {movementType === 'EXIT' ? 'No se puede sacar más de lo disponible.' : 'La entrada se sumará a esta cantidad.'}</p>}<div className="form-actions"><Submit>{movementType === 'ENTRY' ? 'Guardar entrada' : 'Guardar salida'}</Submit></div></form></Panel><div className="section-gap movement-history"><div className="movement-history-heading"><h2>Historial de movimientos</h2><p>Consulta las entradas y salidas registradas.</p></div>{data.movements.length ? <Table columns={['Fecha', 'Tipo', 'Producto', 'Bodega', 'Cantidad', 'Nota']}>{data.movements.map(m => <tr key={m.id}><td>{date(m.createdAt)}</td><td>{m.type === 'ENTRY' ? 'Entrada' : 'Salida'}</td><td>{m.product.name}</td><td>{m.location.name}</td><td>{amount(m.quantity)} {m.product.unit}</td><td className="movement-note">{m.note || '—'}</td></tr>)}</Table> : <Empty>Aún no hay movimientos registrados.</Empty>}</div></>
    if (view === 'counts') return <><div className="page-heading"><div><h1>Revisar inventario</h1><p>Compara lo que contaste con el sistema y con el conteo anterior.</p></div></div><Panel title="Nueva revisión">{products.some(p => p.active) && locations.length ? <InventoryReviewForm products={products.filter(p => p.active)} locations={locations} onSave={(payload, finish) => run(async () => { const review = await post('/inventory-reviews', token, payload); finish(review) }, 'Revisión guardada sin cambiar las existencias.')} /> : <Empty>Primero agrega productos y ubicaciones.</Empty>}</Panel><div className="section-gap"><Panel title="Revisiones recientes">{data.reviews.length ? <ReviewHistory reviews={data.reviews} /> : <Empty>Todavía no hay revisiones individuales.</Empty>}</Panel></div><details className="section-gap"><summary className="button-secondary">Conteos completos anteriores</summary><div className="section-gap"><Panel title="Conteo completo">{products.some(p => p.active) && locations.length ? <CountForm products={products.filter(p => p.active)} locations={locations} onSave={(items, reset) => run(async () => { await post('/inventory-counts', token, { requestId: countKey, items }); setCountKey(uid()); reset() }, 'Conteo guardado sin cambiar las existencias.')} /> : <Empty>Primero agrega productos y ubicaciones.</Empty>}{data.counts.length > 0 && <div className="section-gap"><h3>Conteos guardados</h3>{data.counts.map(c => <p key={c.id}>Conteo #{c.id} · {date(c.createdAt)} · {c._count.items} cantidades</p>)}</div>}</Panel></div></details></>
    if (view === 'suppliers') return <>
      <div className="page-heading"><div><h1>Proveedores</h1><p>Agrega y administra tus contactos de compra.</p></div></div>
      <div id="supplier-form" className="catalog-form"><Panel title={editingSupplier ? `Editar ${editingSupplier.name}` : 'Nuevo proveedor'}>
        <form key={editingSupplier?.id ?? 'new'} onSubmit={async event => { event.preventDefault(); const form = event.currentTarget; const values = vals(form); await run(async () => { if (editingSupplier) { await patch(`/suppliers/${editingSupplier.id}`, token, values); setEditingSupplier(null) } else { await post('/suppliers', token, values); form.reset() } }, editingSupplier ? 'Proveedor actualizado.' : 'Proveedor guardado.') }}>
          <div className="form-grid"><Field label="Nombre"><input name="name" defaultValue={editingSupplier?.name || ''} required /></Field><Field label="Contacto"><input name="contact" defaultValue={editingSupplier?.contact || ''} /></Field><Field label="Teléfono"><input name="phone" type="tel" defaultValue={editingSupplier?.phone || ''} /></Field><Field label="Correo"><input name="email" type="email" defaultValue={editingSupplier?.email || ''} /></Field></div>
          <div className="form-actions">{editingSupplier && <button type="button" className="button-secondary" onClick={() => setEditingSupplier(null)}>Cancelar</button>}<Submit>{editingSupplier ? 'Guardar cambios' : 'Guardar proveedor'}</Submit></div>
        </form>
      </Panel></div>
      <div className="section-gap"><div className="inventory-list-heading"><h2>Proveedores registrados</h2><p>Si ya no usas uno, puedes desactivarlo y volver a activarlo después.</p></div>
        {suppliers.length ? <><div className="inventory-table"><Table columns={['Nombre', 'Contacto', 'Teléfono', 'Correo', 'Estado', 'Acciones']}>{suppliers.map(s => <tr key={s.id}><td>{s.name}</td><td>{s.contact || '—'}</td><td>{s.phone || '—'}</td><td>{s.email || '—'}</td><td>{s.active ? 'Activo' : 'Inactivo'}</td><td><ProductActions product={s} onEdit={setEditingSupplier} onToggle={toggleSupplier} /></td></tr>)}</Table></div>
        <div className="inventory-mobile-list">{suppliers.map(s => <article className="inventory-product panel" key={s.id}><div className="inventory-product-head"><div><strong>{s.name}</strong><p>Contacto: {s.contact || '—'}</p><p>Teléfono: {s.phone || '—'}</p><p>Correo: {s.email || '—'}</p></div><span className={`tag ${s.active ? '' : 'inactive'}`}>{s.active ? 'Activo' : 'Inactivo'}</span></div><ProductActions product={s} onEdit={setEditingSupplier} onToggle={toggleSupplier} /></article>)}</div></> : <Empty>Todavía no hay proveedores registrados.</Empty>}
      </div>
    </>
    if (view === 'locations') return <>
      <div className="page-heading"><div><h1>Ubicaciones</h1><p>Administra las bodegas donde almacenas productos.</p></div></div>
      <div id="location-form" className="catalog-form"><Panel title={editingLocation ? `Editar ${editingLocation.name}` : 'Nueva ubicación'}>
        <form key={editingLocation?.id ?? 'new'} onSubmit={async event => { event.preventDefault(); const form = event.currentTarget; const values = vals(form); await run(async () => { if (editingLocation) { await patch(`/locations/${editingLocation.id}`, token, values); setEditingLocation(null) } else { await post('/locations', token, values); form.reset() } }, editingLocation ? 'Ubicación actualizada.' : 'Ubicación guardada.') }}>
          <Field label="Nombre"><input name="name" defaultValue={editingLocation?.name || ''} required /></Field>
          {editingLocation && <p className="muted-note">El historial de movimientos mostrará el nombre actualizado.</p>}
          <div className="form-actions">{editingLocation && <button type="button" className="button-secondary" onClick={() => setEditingLocation(null)}>Cancelar</button>}<Submit>{editingLocation ? 'Guardar cambios' : 'Guardar ubicación'}</Submit></div>
        </form>
      </Panel></div>
      <div className="section-gap"><div className="inventory-list-heading"><h2>Ubicaciones registradas</h2><p>Puedes desactivar una ubicación cuando ya no tenga existencias. El historial se conserva.</p></div>{error && <p className="notice error" aria-hidden="true">{error}</p>}
        {data.locations.length ? <><div className="inventory-table"><Table columns={['Ubicación', 'Estado', 'Acciones']}>{data.locations.map(l => <tr key={l.id}><td>{l.name}</td><td>{l.active ? 'Activa' : 'Inactiva'}</td><td><ProductActions product={l} onEdit={setEditingLocation} onToggle={toggleLocation} /></td></tr>)}</Table></div>
        <div className="inventory-mobile-list">{data.locations.map(l => <article className="inventory-product panel" key={l.id}><div className="inventory-product-head"><strong>{l.name}</strong><span className={`tag ${l.active ? '' : 'inactive'}`}>{l.active ? 'Activa' : 'Inactiva'}</span></div><ProductActions product={l} onEdit={setEditingLocation} onToggle={toggleLocation} /></article>)}</div></> : <Empty>Todavía no hay ubicaciones registradas. Agrega Casa, Orotina o Cooparroz arriba.</Empty>}
      </div>
    </>
    if (view === 'reports') return <><div className="page-heading"><div><h1>Reportes</h1><p>Descarga la información para revisarla, imprimirla o compartirla.</p></div></div>
      <div className="report-grid"><Panel title="Inventario en PDF"><p>Prepara un documento con las existencias actuales por bodega.</p><div className="report-options"><Field label="Ubicación"><select value={reportLocationId} onChange={e => setReportLocation(e.target.value)}><option value="">Todas las ubicaciones</option>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field><label className="report-check"><input type="checkbox" checked={reportLowStock} onChange={e => setReportLowStock(e.target.checked)} /> Mostrar solo productos con existencias bajas o agotadas</label></div><p className="muted-note">La alerta usa la existencia total de todas las bodegas y el mínimo general del producto.</p><button type="button" className="button-primary" onClick={() => download('pdf')}>Descargar PDF</button></Panel>
      <Panel title="Excel completo"><p>Incluye inventario por ubicación, comparación de los últimos conteos, movimientos y catálogos.</p><p className="muted-note">El Excel incluye todos los registros y no utiliza los filtros del PDF. Las diferencias entre conteos deben revisarse antes de facturar.</p><button type="button" className="button-primary" onClick={() => download('xlsx')}>Descargar Excel</button></Panel>
      <Panel title="Datos en CSV"><p>Descarga las existencias de los productos activos para abrirlas en otra hoja de cálculo.</p><p className="muted-note">El CSV incluye todas las ubicaciones y no utiliza los filtros del PDF.</p><button type="button" className="button-secondary" onClick={() => download('csv')}>Descargar CSV</button></Panel></div></>
    if (view === 'invoices') return <><div className="page-heading"><div><h1>Facturas</h1><p>Registros locales y borradores.</p></div></div><p className="notice">Estos registros no se envían a Hacienda, no comprueban su aceptación y no descuentan inventario. La facturación electrónica aún está pendiente.</p><details><summary className="button-secondary">Crear registro</summary><div className="section-gap"><Panel title="Datos de la factura"><form onSubmit={async event => {
      event.preventDefault(); const form = event.currentTarget; const v = vals(form)
      const lines = invoiceLines.map(line => ({ code: v[`code-${line}`], description: v[`description-${line}`], unit: v[`unit-${line}`], quantity: v[`quantity-${line}`], unitPrice: v[`unitPrice-${line}`], discount: v[`discount-${line}`], tax: v[`tax-${line}`] }))
      const payload = { requestId: invoiceKey, kind: invoiceKind, customerName: v.customerName, customerIdentification: v.customerIdentification, customerEmail: v.customerEmail, currency: v.currency, saleCondition: v.saleCondition, creditDays: v.creditDays || null, paymentMethod: v.paymentMethod, notes: v.notes, lines, ...(invoiceKind === 'EXTERNAL_RECORDED' ? { externalNumber: v.externalNumber, externalKey: v.externalKey, issuedAt: new Date(v.issuedAt).toISOString() } : {}) }
      await run(async () => { await post('/invoices', token, payload); setInvoiceKey(uid()); setInvoiceLines([uid()]); form.reset() }, 'Registro guardado. No se emitió una factura electrónica.')
    }}><div className="form-grid"><Field label="Tipo"><select value={invoiceKind} onChange={e => setInvoiceKind(e.target.value)}><option value="DRAFT">Borrador interno</option><option value="EXTERNAL_RECORDED">Factura emitida externamente</option></select></Field><p className="invoice-type-help">{invoiceKind === 'DRAFT' ? 'Guarda los datos como un registro interno. Por ahora no se puede editar ni emitir como factura electrónica.' : 'Registra los datos de una factura que ya se emitió en otro sistema. Necesitas su número, clave y fecha.'}</p><Field label="Cliente"><input name="customerName" required /></Field><Field label="Identificación"><input name="customerIdentification" /></Field><Field label="Correo"><input name="customerEmail" type="email" /></Field><Field label="Moneda"><input name="currency" defaultValue="CRC" minLength="3" maxLength="3" required /></Field><Field label="Condición de venta"><input name="saleCondition" placeholder="Contado o crédito" required /></Field><Field label="Días de crédito"><input name="creditDays" type="number" min="0" max="3650" /></Field><Field label="Medio de pago"><input name="paymentMethod" /></Field>{invoiceKind === 'EXTERNAL_RECORDED' && <><Field label="Número de factura"><input name="externalNumber" required /></Field><Field label="Clave"><input name="externalKey" required /></Field><Field label="Fecha y hora de emisión"><input name="issuedAt" type="datetime-local" required /></Field></>}<Field label="Notas"><input name="notes" /></Field></div><p className="muted-note">Introduce el impuesto de cada línea según el comprobante o las reglas que se validen con el cliente. El sistema no determina la tarifa fiscal.</p>{invoiceLines.map((line, index) => <div key={line} className="invoice-line"><h3>Línea {index + 1}</h3><div className="form-grid"><Field label="Código"><input name={`code-${line}`} /></Field><Field label="Producto o servicio"><input name={`description-${line}`} required /></Field><Field label="Presentación"><input name={`unit-${line}`} required /></Field><Field label="Cantidad"><input name={`quantity-${line}`} type="number" step="0.001" min="0.001" required /></Field><Field label="Precio unitario"><input name={`unitPrice-${line}`} type="number" step="0.01" min="0" required /></Field><Field label="Descuento en monto"><input name={`discount-${line}`} type="number" step="0.01" min="0" defaultValue="0" required /></Field><Field label="Impuesto en monto"><input name={`tax-${line}`} type="number" step="0.01" min="0" required /></Field></div>{invoiceLines.length > 1 && <button className="button-secondary section-gap" type="button" onClick={() => setInvoiceLines(current => current.filter(id => id !== line))}>Quitar línea</button>}</div>)}<div className="form-actions"><button className="button-secondary" type="button" onClick={() => setInvoiceLines(current => [...current, uid()])}>Agregar línea</button><Submit>Guardar registro</Submit></div></form></Panel></div></details><div className="section-gap"><Panel title="Facturas registradas">{data.invoices.length ? <Table columns={['Fecha', 'Cliente', 'Tipo', 'Total']}>{data.invoices.map(i => <tr key={i.id}><td>{date(i.issuedAt || i.createdAt)}</td><td>{i.customerName}</td><td>{i.kind === 'DRAFT' ? 'Borrador' : 'Referencia externa'}</td><td>{i.currency} {amount(i.total)}</td></tr>)}</Table> : <Empty />}</Panel></div><p className="muted-note">La emisión electrónica, la edición y la vinculación de salidas siguen pendientes.</p></>
    if (view === 'assistant') return <><div className="page-heading"><div><h1>Asistente</h1><p>Consulta tu inventario y prepara operaciones conversando.</p></div></div><Panel title="Tu consulta">
      <div className="gemini-connection" role="status"><span className={`gemini-dot ${geminiStatus === 'connected' ? 'is-connected' : ''}`} aria-hidden="true" /><span>{({ unknown: 'Conexión sin comprobar', checking: 'Comprobando conexión con Gemini…', connected: 'Gemini disponible · conexión comprobada', offline: 'Sin conexión en este dispositivo', unavailable: 'Gemini no disponible en la última prueba', not_configured: 'Falta configurar la clave de Gemini' })[geminiStatus]}</span><button type="button" className="button-secondary" onClick={() => geminiMonitor.current?.check()} disabled={checkingGemini}>{checkingGemini ? 'Comprobando…' : 'Comprobar conexión'}</button></div><p className="muted-note">Al entrar o recuperar conexión, se comprueba Gemini. El servidor también necesita internet; la aplicación todavía no funciona completamente sin conexión.</p>
      <Field label="Tipo de consulta"><select value={mode} onChange={e => { const nextMode = e.target.value; autoGemini.current = nextMode === 'gemini'; setMode(nextMode); setPendingAction(null); if (nextMode === 'gemini') geminiMonitor.current?.check() }}><option value="local">Inventario local</option><option value="gemini">Gemini · asistente con internet</option></select></Field>
      {mode === 'gemini' && <><label className="consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Acepto enviar mis preguntas y el historial del chat de Gemini a Google.</label><label className="consent"><input type="checkbox" checked={shareInventory} onChange={e => setShareInventory(e.target.checked)} /> Compartir nombres, códigos, presentaciones, existencias por ubicación y mínimos de los productos activos para consultar el inventario.</label></>}
      <div className="assistant-help section-gap"><p>{mode === 'local' ? 'Consulta alertas, productos y movimientos por fecha.' : 'Pide crear una bodega, categoría, proveedor o producto, o registrar una entrada o salida. Revisa y confirma antes de guardar. Para consultar existencias, activa la opción de compartir inventario.'}</p><div className="suggestions">{(mode === 'local' ? ['Productos con bajo stock', 'Salidas de esta semana', 'Inventario de [nombre del producto] en Casa'] : ['Quiero crear una bodega', 'Quiero registrar una entrada', 'Quiero crear un producto']).map(example => <button className="suggestion" type="button" key={example} onClick={() => setChatQuery(example)}>{example}</button>)}</div><p className="muted-note">Selecciona un ejemplo o escribe tu consulta.</p></div>
      <div className="conversation section-gap" aria-live="polite">{conversation.map((m, i) => <div className={`bubble ${m.role === 'Tú' ? 'user' : 'bot'}`} key={i}><strong>{m.role}: </strong>{m.text}</div>)}</div>
      {mode === 'gemini' && pendingAction && <section className="assistant-preview" aria-label="Revisar operación"><h3>{pendingAction.title}</h3><p>Comprueba estos datos. Solo se guardarán si confirmas.</p><ul>{pendingAction.details.map((detail, i) => <li key={i}>{detail}</li>)}</ul><div className="assistant-actions"><button type="button" className="button-primary" disabled={busy} onClick={confirmAssistantAction}>{busy ? 'Guardando…' : 'Confirmar y guardar'}</button><button type="button" className="button-secondary" disabled={busy} onClick={() => setPendingAction(null)}>Cancelar</button></div></section>}
      <form className="chat-form" onSubmit={ask}><input name="query" aria-label="Escribe tu consulta" value={chatQuery} onChange={e => setChatQuery(e.target.value)} placeholder="Escribe tu consulta" maxLength="500" required /><button className="button-primary" disabled={busy}>{busy ? 'Espera…' : 'Enviar'}</button></form><p className="muted-note">Gemini necesita internet y puede equivocarse. Revisa siempre los datos que propone.</p>
    </Panel></>
    return null
  }
  const navButton = item => { const Icon = item.icon; return <button key={item.id} type="button" title={menuCollapsed ? item.label : undefined} aria-label={item.label} aria-current={view === item.id ? 'page' : undefined} className={`nav-item ${view === item.id ? 'active' : ''}`} onClick={() => { setView(item.id); setError(''); setMessage('') }}><Icon size={21} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">{item.label}</span></button> }
  return <div className="app-shell"><aside className={`sidebar ${menuCollapsed ? 'sidebar-collapsed' : ''}`}><div className="brand-mark"><span className="brand-logo-frame"><img className="brand-logo-small" src="/rag-byagro-logo.jpeg" alt="Logo de RAG byAgro" /></span><div className="brand-copy"><strong>RAG byAgro</strong><span>Agrícola Rancho Grande</span></div></div><button className="sidebar-toggle" type="button" aria-label={menuCollapsed ? 'Expandir menú' : 'Reducir menú'} aria-expanded={!menuCollapsed} onClick={() => setMenuCollapsed(value => !value)}>{menuCollapsed ? <ChevronRight size={18} /> : <><ChevronLeft size={18} /><span>Reducir menú</span></>}</button><nav className="nav-list" aria-label="Navegación principal">{nav.map(navButton)}</nav><button className="nav-item logout" title={menuCollapsed ? 'Cerrar sesión' : undefined} aria-label="Cerrar sesión" onClick={logout}><LogOut size={18} /><span className="nav-label">Cerrar sesión</span></button></aside><div className="main-area"><header className="topbar"><span className="topbar-title">{title}</span><button className="mobile-logout" onClick={logout}>Salir</button></header><main><section className="page">{offline.phase === 'online' && offline.local && <p className="offline-ready" role="status">Inventario guardado en este dispositivo · última copia: {date(offline.local.updatedAt)}</p>}{offline.phase === 'server-only' && <p className="notice">{offline.reason}</p>}{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}<fieldset className="content-fieldset" disabled={busy}>{content()}</fieldset></section></main></div><nav className="mobile-nav" aria-label="Navegación móvil">{nav.map(item => { const Icon = item.icon; return <button key={item.id} type="button" aria-current={view === item.id ? 'page' : undefined} className={view === item.id ? 'active' : ''} onClick={() => { setView(item.id); setError(''); setMessage('') }}><Icon size={19} /><span>{item.label}</span></button> })}</nav></div>
}
export default App
