const ExcelJS = require('exceljs');
const { Prisma } = require('@prisma/client');

function addSheet(workbook, name, columns, rows) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:4', margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
  sheet.columns = columns.map(column => ({ key: column.key, width: column.width || 20 }));
  const end = Math.max(columns.length, 2);
  sheet.mergeCells(1, 1, 1, end);
  sheet.mergeCells(2, 1, 2, end);
  const title = sheet.getCell('A1'); title.value = `AGRÍCOLA RANCHO GRANDE  |  ${name.toUpperCase()}`; title.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } }; title.alignment = { vertical: 'middle', indent: 1 }; title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174C37' } };
  sheet.getRow(1).height = 32;
  const subtitle = sheet.getCell('A2'); subtitle.value = `Generado: ${new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Costa_Rica' }).format(workbook.created)} · Hora de Costa Rica`; subtitle.font = { name: 'Calibri', size: 10, color: { argb: 'FF385948' } }; subtitle.alignment = { vertical: 'middle', indent: 1 }; subtitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F1EA' } };
  sheet.getRow(2).height = 23;
  sheet.getRow(3).height = 8;
  const header = sheet.getRow(4); header.values = columns.map(column => column.header); header.height = 30;
  header.eachCell(cell => { cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF276342' } }; cell.alignment = { vertical: 'middle', wrapText: true }; });
  sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: columns.length } };
  for (const value of rows) {
    const row = sheet.addRow(value); row.height = 22;
    row.eachCell({ includeEmpty: true }, cell => { cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF21382B' } }; cell.alignment = { vertical: 'middle' }; if (row.number % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F7F3' } }; });
  }
  sheet.headerFooter.oddFooter = '&LAgrícola Rancho Grande&C&F&R Página &P de &N';
  return sheet;
}

async function createInventoryWorkbook(db) {
  const data = await db.$transaction(async tx => ({
    locations: await tx.location.findMany({ orderBy: { id: 'asc' } }),
    products: await tx.product.findMany({ include: { category: true, supplier: true, stocks: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    movements: await tx.movement.findMany({ include: { product: true, location: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    suppliers: await tx.supplier.findMany({ orderBy: { name: 'asc' } }),
    categories: await tx.category.findMany({ orderBy: { name: 'asc' } }),
    counts: await tx.inventoryCount.findMany({ orderBy: { id: 'desc' }, take: 2, include: { items: true } }),
    reviews: await tx.inventoryReview.findMany({ orderBy: { id: 'desc' } }),
  }));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Agricola Rancho Grande';
  workbook.created = new Date();
  const columns = [
    { header: 'Producto', key: 'product', width: 38 },
    { header: 'Presentacion', key: 'unit', width: 20 },
    ...data.locations.map(location => ({ header: location.name, key: `location_${location.id}`, width: 18 })),
    { header: 'Total', key: 'total', width: 16 },
    { header: 'Anterior (ver Comparacion)', key: 'previous', width: 24 },
    { header: 'Diferencia (ver Comparacion)', key: 'toInvoice', width: 26 },
  ];
  const inventoryRows = data.products.map(product => {
    const row = { product: product.name, unit: product.unit, total: Number(product.stock) };
    for (const location of data.locations) {
      const balance = product.stocks.find(stock => stock.locationId === location.id);
      row[`location_${location.id}`] = balance ? Number(balance.quantity) : 0;
    }
    // Previous counts are not yet recorded. Leave both cells blank rather than inventing sales.
    return row;
  });
  const inventory = addSheet(workbook, 'Inventario', columns, inventoryRows);
  inventory.getCell(4, columns.length - 1).note = 'Consulte la hoja Comparacion para ver el ultimo conteo anterior.';
  inventory.getCell(4, columns.length).note = 'Consulte la hoja Comparacion; una diferencia no es necesariamente una venta.';
  // The physical comparison is a separate sheet: live stock can change after a count.
  const latest = data.counts[0], previous = data.counts[1];
  const previousByKey = new Map((previous?.items || []).map(item => [`${item.productId}:${item.locationId}`, item]));
  const physicalRows = (latest?.items || []).map(item => {
    const before = previousByKey.get(`${item.productId}:${item.locationId}`);
    return { product: item.productName, unit: item.productUnit, location: item.locationName,
      current: Number(item.quantity), previous: before ? Number(before.quantity) : null,
      difference: before ? Number(before.quantity.minus(item.quantity)) : null };
  });
  const countsSheet = addSheet(workbook, 'Conteos fisicos', [
    { header: 'Producto', key: 'product', width: 38 }, { header: 'Presentacion', key: 'unit' }, { header: 'Ubicacion', key: 'location' },
    { header: 'Conteo actual', key: 'current' }, { header: 'Conteo anterior', key: 'previous' }, { header: 'Diferencia', key: 'difference' },
  ], physicalRows);
  countsSheet.getCell('F4').note = 'Anterior menos actual. Las entradas y otros ajustes tambien afectan la diferencia; debe revisarse antes de facturar.';
  const totalsByProduct = new Map();
  for (const item of latest?.items || []) {
    const group = totalsByProduct.get(item.productId) || { name: item.productName, unit: item.productUnit, current: new Prisma.Decimal(0), previous: new Prisma.Decimal(0), comparable: Boolean(previous), keys: new Set() };
    const before = previousByKey.get(`${item.productId}:${item.locationId}`);
    group.current = group.current.plus(item.quantity); group.keys.add(item.locationId);
    if (before) group.previous = group.previous.plus(before.quantity); else group.comparable = false;
    totalsByProduct.set(item.productId, group);
  }
  for (const item of previous?.items || []) {
    const group = totalsByProduct.get(item.productId);
    if (group && !group.keys.has(item.locationId)) group.comparable = false;
  }
  const comparison = [...totalsByProduct.values()].map(g => ({ product: g.name, unit: g.unit, current: Number(g.current), previous: g.comparable ? Number(g.previous) : null, difference: g.comparable ? Number(g.previous.minus(g.current)) : null }));
  const compareSheet = addSheet(workbook, 'Comparacion', [
    { header: 'Producto', key: 'product', width: 38 }, { header: 'Presentacion', key: 'unit' }, { header: 'Total conteo actual', key: 'current', width: 22 },
    { header: 'Inventario anterior', key: 'previous', width: 22 }, { header: 'Diferencia para revisar', key: 'difference', width: 25 },
  ], comparison);
  compareSheet.getCell('E4').note = 'Anterior menos actual, no es automaticamente una venta. No se compara si cambiaron las ubicaciones del producto.';
  compareSheet.getCell('C4').note = latest ? `Conteo ${latest.id}: ${latest.createdAt.toISOString()}` : 'Todavia no hay conteos guardados.';
  compareSheet.getCell('D4').note = previous ? `Conteo ${previous.id}: ${previous.createdAt.toISOString()}` : 'Todavia no hay un conteo anterior.';
  const reviewSheet = addSheet(workbook, 'Revisiones', [
    { header: 'Fecha UTC', key: 'date', width: 28 }, { header: 'Producto', key: 'product', width: 38 }, { header: 'Presentacion', key: 'unit' }, { header: 'Ubicacion', key: 'location' },
    { header: 'Cantidad contada', key: 'quantity' }, { header: 'Sistema al revisar', key: 'system' }, { header: 'Diferencia sistema', key: 'systemDifference', width: 22 },
    { header: 'Conteo anterior', key: 'previous' }, { header: 'Fecha anterior UTC', key: 'previousAt', width: 28 }, { header: 'Cambio desde anterior', key: 'previousDifference', width: 24 },
  ], data.reviews.map(review => ({ date: review.createdAt.toISOString(), product: review.productName, unit: review.productUnit, location: review.locationName,
    quantity: Number(review.quantity), system: Number(review.systemQuantity), systemDifference: Number(review.quantity.minus(review.systemQuantity)),
    previous: review.previousQuantity === null ? null : Number(review.previousQuantity), previousAt: review.previousAt?.toISOString() || '',
    previousDifference: review.previousQuantity === null ? null : Number(review.quantity.minus(review.previousQuantity)) })));
  reviewSheet.getCell('G4').note = 'Cantidad contada menos existencia del sistema al guardar la revisión.';
  reviewSheet.getCell('J4').note = 'Cantidad contada menos conteo anterior para el mismo producto y ubicación. No implica por sí sola una venta.';
  addSheet(workbook, 'Productos', [
    { header: 'Codigo', key: 'code' }, { header: 'Producto', key: 'name', width: 38 }, { header: 'Presentacion', key: 'unit' },
    { header: 'Categoria', key: 'category' }, { header: 'Proveedor', key: 'supplier' }, { header: 'Costo', key: 'cost' },
    { header: 'Precio', key: 'price' }, { header: 'Minimo general', key: 'minimum' }, { header: 'Existencia total', key: 'stock' }, { header: 'Activo', key: 'active' },
  ], data.products.map(p => ({ code: p.code, name: p.name, unit: p.unit, category: p.category.name, supplier: p.supplier?.name || '', cost: Number(p.cost), price: Number(p.price), minimum: Number(p.minimum), stock: Number(p.stock), active: p.active ? 'Si' : 'No' })));
  const movements = addSheet(workbook, 'Movimientos', [
    { header: 'Fecha UTC', key: 'date', width: 25 }, { header: 'Tipo', key: 'type' }, { header: 'Codigo', key: 'code' },
    { header: 'Producto', key: 'product', width: 38 }, { header: 'Presentacion', key: 'unit' }, { header: 'Ubicacion', key: 'location' },
    { header: 'Cantidad', key: 'quantity' }, { header: 'Nota', key: 'note', width: 38 }, { header: 'Identificador', key: 'requestId', width: 38 },
  ], data.movements.map(m => ({ date: m.createdAt.toISOString(), type: m.type === 'ENTRY' ? 'Entrada' : 'Salida', code: m.product.code, product: m.product.name, unit: m.product.unit, location: m.location.name, quantity: Number(m.quantity), note: m.note || '', requestId: m.requestId })));
  movements.getColumn('date').width = 28;
  addSheet(workbook, 'Proveedores', [
    { header: 'Nombre', key: 'name', width: 35 }, { header: 'Contacto', key: 'contact' }, { header: 'Telefono', key: 'phone' },
    { header: 'Correo', key: 'email', width: 30 }, { header: 'Notas', key: 'notes', width: 40 }, { header: 'Activo', key: 'active' },
  ], data.suppliers.map(s => ({ name: s.name, contact: s.contact || '', phone: s.phone || '', email: s.email || '', notes: s.notes || '', active: s.active ? 'Si' : 'No' })));
  addSheet(workbook, 'Categorias', [{ header: 'Categoria', key: 'name', width: 35 }], data.categories.map(c => ({ name: c.name })));
  addSheet(workbook, 'Ubicaciones', [{ header: 'Ubicacion', key: 'name', width: 30 }, { header: 'Activa', key: 'active' }], data.locations.map(l => ({ name: l.name, active: l.active ? 'Si' : 'No' })));
  return workbook.xlsx.writeBuffer();
}
module.exports = { createInventoryWorkbook };
