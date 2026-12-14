const safeCell = value => value == null ? '' : String(value)
const csvCell = value => {
  let valueText = safeCell(value)
  if (/^[\s\x00-\x1f]*[=+@-]/.test(valueText)) valueText = "'" + valueText
  return `"${valueText.replaceAll('"', '""')}"`
}
export function inventoryRows(local) {
  return local.products.filter(product => product.active).flatMap(product => {
    const places = local.locations.filter(location => location.active)
    return (places.length ? places : [null]).map(location => [product.code, product.name, product.unit, location?.name || 'Sin ubicaciones', location ? product.stocks.find(stock => stock.locationId === location.id)?.quantity ?? '0' : '0', product.stock, product.minimum, product.cost, product.price])
  })
}
const columns = ['Código', 'Producto', 'Presentación', 'Ubicación', 'Existencia en ubicación', 'Existencia total', 'Mínimo', 'Costo', 'Precio']
export function createLocalCsv(local) {
  return new Blob(['\ufeff' + [columns, ...inventoryRows(local)].map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
}
export async function createLocalPdf(local) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: 'landscape' })
  doc.setFillColor(23, 76, 55); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 25, 'F')
  doc.setTextColor(255, 255, 255); doc.setFontSize(17); doc.text('Agrícola Rancho Grande · Inventario', 14, 16)
  doc.setTextColor(45, 65, 52); doc.setFontSize(9); doc.text(`Generado: ${new Date().toLocaleString('es-CR')} · Datos de este dispositivo`, 14, 33)
  autoTable(doc, { startY: 38, head: [columns], body: inventoryRows(local).map(row => row.map(safeCell)), styles: { fontSize: 8, overflow: 'linebreak' }, headStyles: { fillColor: [39, 99, 66] }, alternateRowStyles: { fillColor: [242, 247, 243] }, margin: { left: 14, right: 14 } })
  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' })
}
export async function createInvoiceCopyPdf(invoice) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  if (!invoice || !Array.isArray(invoice.lines) || !invoice.lines.length) throw new Error('El registro no tiene líneas para mostrar.')
  const doc = new jsPDF()
  doc.setFillColor(23, 76, 55); doc.rect(0, 0, 210, 28, 'F')
  doc.setTextColor(255, 255, 255); doc.setFontSize(17); doc.text('Agrícola Rancho Grande', 14, 12)
  doc.setFontSize(10); doc.text('Copia de registro interno', 14, 21)
  doc.setTextColor(45, 65, 52); doc.setFontSize(9)
  const lines = [
    `Referencia interna: ${invoice.id}`,
    `Fecha: ${new Date(invoice.issuedAt || invoice.createdAt).toLocaleString('es-CR', { timeZone: 'America/Costa_Rica' })}`,
    `Tipo de registro: ${invoice.kind === 'DRAFT' ? 'Borrador interno' : 'Factura registrada externamente'}`,
    `Cliente: ${safeCell(invoice.customerName)}`,
    ...(invoice.customerIdentification ? [`Identificación: ${invoice.customerIdentification}`] : []),
    ...(invoice.customerEmail ? [`Correo: ${invoice.customerEmail}`] : []),
    ...(invoice.externalNumber ? [`Número externo: ${invoice.externalNumber}`] : []),
    ...(invoice.externalKey ? [`Clave externa: ${invoice.externalKey}`] : []),
    `Condición de venta: ${safeCell(invoice.saleCondition)}`,
    ...(invoice.creditDays != null ? [`Días de crédito: ${invoice.creditDays}`] : []),
    ...(invoice.paymentMethod ? [`Medio de pago: ${invoice.paymentMethod}`] : []),
  ]
  let y = 35
  for (const line of lines) {
    const wrapped = doc.splitTextToSize(line, 182)
    doc.text(wrapped, 14, y); y += wrapped.length * 5
  }
  autoTable(doc, {
    startY: y + 3,
    head: [['Producto / servicio', 'Cant.', 'Precio', 'Desc.', 'Imp.', 'Total']],
    body: invoice.lines.map(line => [safeCell(line.description) + (line.unit ? ` (${line.unit})` : ''), safeCell(line.quantity), safeCell(line.unitPrice), safeCell(line.discount), safeCell(line.tax), safeCell(line.total)]),
    styles: { fontSize: 8, overflow: 'linebreak' }, headStyles: { fillColor: [39, 99, 66] }, alternateRowStyles: { fillColor: [242, 247, 243] }, margin: { left: 14, right: 14 },
  })
  const currency = safeCell(invoice.currency)
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 4,
    body: [['Subtotal después de descuento', `${currency} ${invoice.subtotal}`], ['Descuentos incluidos', `${currency} ${invoice.discountTotal}`], ['Impuestos', `${currency} ${invoice.taxTotal}`], ['Total', `${currency} ${invoice.total}`]],
    theme: 'plain', margin: { left: 105, right: 14 }, styles: { fontSize: 9 }, columnStyles: { 1: { halign: 'right' } },
  })
  if (invoice.notes) autoTable(doc, { startY: doc.lastAutoTable.finalY + 3, body: [['Notas', invoice.notes]], theme: 'plain', styles: { fontSize: 9, overflow: 'linebreak' }, margin: { left: 14, right: 14 } })
  autoTable(doc, { startY: doc.lastAutoTable.finalY + 4, body: [['Copia para control interno. No es un comprobante electrónico emitido por esta aplicación.']], theme: 'plain', styles: { fontSize: 8, textColor: [90, 90, 90] }, margin: { left: 14, right: 14 } })
  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' })
}
export async function createLocalWorkbook(local) {
  const imported = await import('exceljs')
  const ExcelJS = imported.default || imported
  const workbook = new ExcelJS.Workbook(); workbook.creator = 'Agrícola Rancho Grande'; workbook.created = new Date()
  function add(name, headers, rows) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2 }] })
    sheet.addRow([`AGRÍCOLA RANCHO GRANDE · ${name.toUpperCase()}`]); sheet.addRow(headers)
    sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF174C37' } }
    sheet.getRow(2).eachCell(cell => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF276342' } } })
    for (const row of rows) sheet.addRow(row.map(safeCell))
    sheet.columns.forEach(column => { column.width = 22 })
    sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: headers.length } }
  }
  add('Inventario', columns, inventoryRows(local))
  add('Categorías', ['Nombre'], local.categories.map(item => [item.name]))
  add('Proveedores', ['Nombre', 'Contacto', 'Teléfono', 'Correo', 'Notas', 'Estado'], local.suppliers.map(item => [item.name, item.contact, item.phone, item.email, item.notes, item.active ? 'Activo' : 'Inactivo']))
  add('Movimientos', ['Fecha', 'Tipo', 'Producto', 'Ubicación', 'Cantidad', 'Nota'], local.movements.map(item => [item.createdAt, item.type, local.products.find(product => product.id === item.productId)?.name || '', local.locations.find(location => location.id === item.locationId)?.name || '', item.quantity, item.note]))
  add('Conteos', ['Fecha', 'Producto', 'Ubicación', 'Cantidad'], local.counts.flatMap(count => count.items.map(item => [count.createdAt, item.productName, item.locationName, item.quantity])))
  add('Revisiones', ['Fecha', 'Producto', 'Ubicación', 'Contado', 'Existencia del sistema', 'Conteo anterior'], local.reviews.map(item => [item.createdAt, item.productName, item.locationName, item.quantity, item.systemQuantity, item.previousQuantity]))
  add('Facturas', ['Fecha', 'Tipo', 'Cliente', 'Moneda', 'Subtotal', 'Descuento', 'Impuesto', 'Total'], local.invoices.map(item => [item.issuedAt || item.createdAt, item.kind, item.customerName, item.currency, item.subtotal, item.discountTotal, item.taxTotal, item.total]))
  return new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
