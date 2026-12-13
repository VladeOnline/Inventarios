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
