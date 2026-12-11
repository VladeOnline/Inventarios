import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, ArrowRight, BarChart3, Boxes, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Eye, EyeOff, FileText, House, LockKeyhole, LogOut, Mail, MessageCircle, PackagePlus, Truck, Warehouse } from 'lucide-react'
import { buildMovementSeries } from './movement-chart'
import { normalizeQuantity, quantityError } from './quantity'
import { prepareCount } from './inventory-count'
import { prepareAssistantAction } from './assistant-actions'

const API = import.meta.env.VITE_API_BASE_URL || '/api'
const nav = [
  { id: 'dashboard', label: 'Inicio', icon: House }, { id: 'inventory', label: 'Inventario', icon: Boxes },
  { id: 'movements', label: 'Movimientos', icon: ArrowLeftRight }, { id: 'counts', label: 'Conteos', icon: ClipboardList },
  { id: 'suppliers', label: 'Proveedores', icon: Truck }, { id: 'locations', label: 'Ubicaciones', icon: Warehouse },
  { id: 'invoices', label: 'Facturas', icon: FileText }, { id: 'reports', label: 'Reportes', icon: BarChart3 },
  { id: 'assistant', label: 'Asistente', icon: MessageCircle },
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
  return <div className="review-history">{reviews.map(review => <article key={review.id}><strong>{review.productName} · {review.locationName}</strong><span>{costaRicaDate(review.createdAt)} · Contado: {amount(review.quantity)} {review.productUnit} · Sistema: {amount(review.systemQuantity)} · Diferencia: {reviewDifference(review.quantity, review.systemQuantity)}</span><span>{review.previousQuantity === null ? 'Sin conteo anterior' : `Conteo anterior: ${amount(review.previousQuantity)} · Cambio: ${reviewDifference(review.quantity, review.previousQuantity)}`}</span></article>)}<p className="muted-note">Se muestran hasta las 50 revisiones más recientes. El Excel incluye el historial completo.</p></div>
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

function Login({ onLogin }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [showPassword, setShowPassword] = useState(false)
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true)
    try { const result = await post('/auth/login', null, vals(event.currentTarget)); onLogin(result.token) }
    catch (e) { setError(e.message) } finally { setBusy(false) }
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
          <div className="login-intro"><span className="login-overline">RANCHO GRANDE · ACCESO</span><h1 id="login-heading">Bienvenido de nuevo</h1><p>Ingresa tus datos para continuar.</p></div>
          <form onSubmit={submit} className="login-form">
            <div className="login-field"><label htmlFor="login-email">Correo electrónico</label><div className="login-input"><Mail size={18} aria-hidden="true" /><input id="login-email" name="email" type="email" autoComplete="username" placeholder="tu@correo.com" required /></div></div>
            <div className="login-field"><label htmlFor="login-password">Contraseña</label><div className="login-input"><LockKeyhole size={18} aria-hidden="true" /><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Escribe tu contraseña" required /><button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={showPassword}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
            {error && <p className="notice error" role="alert">{error}</p>}
            <button className="login-submit" type="submit" disabled={busy}><span>{busy ? 'Ingresando…' : 'Ingresar a mi cuenta'}</span><ArrowRight size={19} aria-hidden="true" /></button>
          </form>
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
  const [movementKey, setMovementKey] = useState(uid), [countKey, setCountKey] = useState(uid), [invoiceKey, setInvoiceKey] = useState(uid)
  const [movementType, setMovementType] = useState('ENTRY'), [movementProduct, setMovementProduct] = useState(''), [movementLocation, setMovementLocation] = useState('')
  const [productCategory, setProductCategory] = useState(''), [createdProduct, setCreatedProduct] = useState(null)
  const [editingProduct, setEditingProduct] = useState(null)
  const [editingSupplier, setEditingSupplier] = useState(null), [editingLocation, setEditingLocation] = useState(null)
  const [reportLocation, setReportLocation] = useState(''), [reportLowStock, setReportLowStock] = useState(false)
  const [menuCollapsed, setMenuCollapsed] = useState(false), [navGroups, setNavGroups] = useState({ operations: true, management: true })
  const [invoiceKind, setInvoiceKind] = useState('DRAFT'), [invoiceLines, setInvoiceLines] = useState(() => [uid()])
  const logout = useCallback(() => { sessionStorage.removeItem('rag_token'); setToken(''); setData(null); setConversation([]); setPendingAction(null); setGeminiStatus('unknown'); setConsent(false); setShareInventory(false) }, [])
  const load = useCallback(async () => {
    if (!token) return
    try {
      const [products, locations, categories, suppliers, movements, counts, summary, invoices, reviews] = await Promise.all(['/products', '/locations', '/categories', '/suppliers', '/movements', '/inventory-counts', '/reports/summary', '/invoices', '/inventory-reviews'].map(path => call(path, token)))
      setData({ products, locations, categories, suppliers, movements, counts, summary, invoices, reviews }); setError('')
    } catch (e) { if (e.status === 401) logout(); else setError(`No se pudieron cargar los datos: ${e.message}`) }
  }, [token, logout])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const offline = () => setGeminiStatus('offline')
    const online = async () => {
      setGeminiStatus('unknown')
      if (!token || view !== 'assistant' || mode !== 'gemini') return
      try {
        const result = await call('/assistant/gemini/status', token)
        setGeminiStatus(result.available ? 'connected' : result.reason === 'not_configured' ? 'not_configured' : 'unavailable')
      } catch {
        setGeminiStatus('unavailable')
      }
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [token, view, mode])
  useEffect(() => { if (editingProduct) document.getElementById('product-edit')?.scrollIntoView({ block: 'start' }) }, [editingProduct])
  useEffect(() => { if (editingSupplier) document.getElementById('supplier-form')?.scrollIntoView({ block: 'start' }) }, [editingSupplier])
  useEffect(() => { if (editingLocation) document.getElementById('location-form')?.scrollIntoView({ block: 'start' }) }, [editingLocation])
  const run = async (fn, text) => { setBusy(true); setError(''); setMessage(''); try { await fn(); await load(); setMessage(text) } catch (e) { setError(e.message) } finally { setBusy(false) } }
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
  async function checkGemini() {
    setCheckingGemini(true)
    try {
      const result = await call('/assistant/gemini/status', token)
      setGeminiStatus(result.available ? 'connected' : result.reason === 'not_configured' ? 'not_configured' : 'unavailable')
    } catch {
      setGeminiStatus(navigator.onLine ? 'unavailable' : 'offline')
    } finally {
      setCheckingGemini(false)
    }
  }
  async function confirmAssistantAction() {
    if (!pendingAction || busy) return
    setBusy(true)
    try {
      await post(pendingAction.path, token, pendingAction.body)
      setConversation(c => [...c, { role: 'Sistema', text: `${pendingAction.title}: guardado correctamente.`, mode: 'gemini' }])
      setPendingAction(null)
      await load()
    } catch (e) {
      setConversation(c => [...c, { role: 'Sistema', text: `No se guardó: ${e.message}`, mode: 'gemini' }])
    } finally {
      setBusy(false)
    }
  }
  if (!token) return <Login onLogin={value => { sessionStorage.setItem('rag_token', value); setToken(value) }} />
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
    if (!data) return <Empty>Cargando información…</Empty>
    if (view === 'dashboard') return <>
      <section className="dashboard-hero">
        <div className="hero-content"><span className="hero-eyebrow">RANCHO GRANDE · INVENTARIO</span><h1>Tu negocio,<br /><span>a la vista.</span></h1><p>Consulta tus existencias y registra lo que se mueve.</p><button className="hero-action" onClick={() => setView('movements')}><PackagePlus size={19} /> Registrar movimiento <ArrowRight size={18} aria-hidden="true" /></button></div>
        <div className="hero-brand"><div className="hero-brand-card"><img src="/rag-byagro-logo.jpeg" alt="RAG byAgro" /></div><span className="hero-brand-caption">AGRÍCOLA RANCHO GRANDE</span></div>
      </section>
      <section aria-labelledby="summary-heading"><div className="dashboard-section-heading"><div><span className="section-eyebrow">PANORAMA GENERAL</span><h2 id="summary-heading">Así está tu inventario</h2></div><span className="dashboard-hint">Datos actuales</span></div>
      <div className="kpi-grid"><article className="panel kpi"><span className="kpi-icon"><Boxes size={18} aria-hidden="true" /></span><span>Productos activos</span><strong className="kpi-value">{data.summary.products}</strong></article><article className="panel kpi kpi-alert"><span className="kpi-icon"><ClipboardList size={18} aria-hidden="true" /></span><span>Alertas de existencias</span><strong className="kpi-value">{data.summary.lowStock}</strong><small>Productos con existencias bajas o agotadas</small></article><article className="panel kpi"><span className="kpi-icon"><BarChart3 size={18} aria-hidden="true" /></span><span>Valor estimado al costo</span><strong className="kpi-value">₡{amount(data.summary.inventoryCost)}</strong></article><article className="panel kpi"><span className="kpi-icon"><Warehouse size={18} aria-hidden="true" /></span><span>Ubicaciones activas</span><strong className="kpi-value">{locations.length}</strong></article></div></section>
      <MovementChart movements={data.movements} />
      <section aria-labelledby="actions-heading"><div className="dashboard-section-heading quick-heading"><div><span className="section-eyebrow">¿QUÉ QUIERES HACER?</span><h2 id="actions-heading">Accesos rápidos</h2></div></div>
      <div className="dashboard-actions"><button className="dashboard-action" onClick={() => setView('inventory')}><span className="action-icon"><Boxes size={21} aria-hidden="true" /></span><span><strong>Revisar inventario</strong><small>Consulta productos y existencias</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button><button className="dashboard-action" onClick={() => setView('counts')}><span className="action-icon"><ClipboardList size={21} aria-hidden="true" /></span><span><strong>Guardar conteo físico</strong><small>Registra lo que hay en cada bodega</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button><button className="dashboard-action" onClick={() => setView('reports')}><span className="action-icon"><BarChart3 size={21} aria-hidden="true" /></span><span><strong>Ir a reportes</strong><small>Descarga el inventario en Excel</small></span><ArrowRight className="action-arrow" size={18} aria-hidden="true" /></button></div></section>
    </>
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
      <Field label="Tipo de consulta"><select value={mode} onChange={e => { const nextMode = e.target.value; setMode(nextMode); setPendingAction(null); if (nextMode === 'gemini') checkGemini() }}><option value="local">Inventario local</option><option value="gemini">Gemini · asistente con internet</option></select></Field>
      {mode === 'gemini' && <><div className="gemini-connection" role="status"><span className={`gemini-dot ${geminiStatus === 'connected' ? 'is-connected' : ''}`} aria-hidden="true" /><span>{({ unknown: 'Conexión sin comprobar', connected: 'Gemini respondió · conexión comprobada', offline: 'Sin conexión en este dispositivo', unavailable: 'Gemini no disponible en la última prueba', not_configured: 'Falta configurar la clave de Gemini' })[geminiStatus]}</span><button type="button" className="button-secondary" onClick={checkGemini} disabled={checkingGemini}>{checkingGemini ? 'Comprobando…' : 'Comprobar conexión'}</button></div><p className="muted-note">El indicador muestra el resultado de la última comprobación. El servidor también necesita internet.</p><label className="consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Acepto enviar mis preguntas y el historial del chat de Gemini a Google.</label><label className="consent"><input type="checkbox" checked={shareInventory} onChange={e => setShareInventory(e.target.checked)} /> Compartir nombres, códigos, presentaciones, existencias por ubicación y mínimos de los productos activos para consultar el inventario.</label></>}
      <div className="assistant-help section-gap"><p>{mode === 'local' ? 'Consulta alertas, productos y movimientos por fecha.' : 'Pide crear una bodega, categoría, proveedor o producto, o registrar una entrada o salida. Revisa y confirma antes de guardar. Para consultar existencias, activa la opción de compartir inventario.'}</p><div className="suggestions">{(mode === 'local' ? ['Productos con bajo stock', 'Salidas de esta semana', 'Inventario de [nombre del producto] en Casa'] : ['Quiero crear una bodega', 'Quiero registrar una entrada', 'Quiero crear un producto']).map(example => <button className="suggestion" type="button" key={example} onClick={() => setChatQuery(example)}>{example}</button>)}</div><p className="muted-note">Selecciona un ejemplo o escribe tu consulta.</p></div>
      <div className="conversation section-gap" aria-live="polite">{conversation.map((m, i) => <div className={`bubble ${m.role === 'Tú' ? 'user' : 'bot'}`} key={i}><strong>{m.role}: </strong>{m.text}</div>)}</div>
      {mode === 'gemini' && pendingAction && <section className="assistant-preview" aria-label="Revisar operación"><h3>{pendingAction.title}</h3><p>Comprueba estos datos. Solo se guardarán si confirmas.</p><ul>{pendingAction.details.map((detail, i) => <li key={i}>{detail}</li>)}</ul><div className="assistant-actions"><button type="button" className="button-primary" disabled={busy} onClick={confirmAssistantAction}>{busy ? 'Guardando…' : 'Confirmar y guardar'}</button><button type="button" className="button-secondary" disabled={busy} onClick={() => setPendingAction(null)}>Cancelar</button></div></section>}
      <form className="chat-form" onSubmit={ask}><input name="query" aria-label="Escribe tu consulta" value={chatQuery} onChange={e => setChatQuery(e.target.value)} placeholder="Escribe tu consulta" maxLength="500" required /><button className="button-primary" disabled={busy}>{busy ? 'Espera…' : 'Enviar'}</button></form><p className="muted-note">Gemini necesita internet y puede equivocarse. Revisa siempre los datos que propone.</p>
    </Panel></>
    return null
  }
  const navButton = item => { const Icon = item.icon; return <button key={item.id} type="button" title={menuCollapsed ? item.label : undefined} aria-label={item.label} aria-current={view === item.id ? 'page' : undefined} className={`nav-item ${view === item.id ? 'active' : ''}`} onClick={() => { setView(item.id); setError(''); setMessage('') }}><Icon size={18} aria-hidden="true" /><span className="nav-label">{item.label}</span></button> }
  const group = (key, label, items) => <div className="nav-group"><button type="button" className="nav-group-toggle" aria-expanded={navGroups[key]} aria-controls={`nav-${key}`} onClick={() => setNavGroups(current => ({ ...current, [key]: !current[key] }))}>{label}<ChevronDown size={16} aria-hidden="true" /></button><div id={`nav-${key}`} hidden={!navGroups[key]}>{items.map(navButton)}</div></div>
  return <div className="app-shell"><aside className={`sidebar ${menuCollapsed ? 'sidebar-collapsed' : ''}`}><div className="brand-mark"><img className="brand-logo-small" src="/rag-byagro-logo.jpeg" alt="RAG byAgro" /><div className="brand-copy"><strong>RAG byAgro</strong><span>Gestión de inventario</span></div></div><button className="sidebar-toggle" type="button" aria-label={menuCollapsed ? 'Expandir menú' : 'Reducir menú'} aria-expanded={!menuCollapsed} onClick={() => setMenuCollapsed(value => !value)}>{menuCollapsed ? <ChevronRight size={18} /> : <><ChevronLeft size={18} /><span>Reducir menú</span></>}</button><nav className="nav-list" aria-label="Navegación principal">{menuCollapsed ? nav.map(navButton) : <>{navButton(nav[0])}{group('operations', 'Inventario y movimientos', nav.slice(1, 4))}{group('management', 'Administración', nav.slice(4, 8))}{navButton(nav[8])}</>}</nav><button className="nav-item logout" title={menuCollapsed ? 'Cerrar sesión' : undefined} aria-label="Cerrar sesión" onClick={logout}><LogOut size={18} /><span className="nav-label">Cerrar sesión</span></button></aside><div className="main-area"><header className="topbar"><span className="topbar-title">{title}</span><button className="mobile-logout" onClick={logout}>Salir</button></header><main><section className="page">{error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}<fieldset className="content-fieldset" disabled={busy}>{content()}</fieldset></section></main></div><nav className="mobile-nav" aria-label="Navegación móvil">{nav.map(item => { const Icon = item.icon; return <button key={item.id} type="button" aria-current={view === item.id ? 'page' : undefined} className={view === item.id ? 'active' : ''} onClick={() => { setView(item.id); setError(''); setMessage('') }}><Icon size={19} /><span>{item.label}</span></button> })}</nav></div>
}
export default App
