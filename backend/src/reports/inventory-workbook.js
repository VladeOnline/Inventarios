const ExcelJS = require('exceljs');
const { Prisma } = require('@prisma/client');

function addSheet(workbook, name, columns, rows) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map(column => ({ header: column.header, key: column.key, width: column.width || 20 }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF276342' } };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  for (const row of rows) sheet.addRow(row);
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
  }));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Agricola Rancho Grande';
  workbook.created = new Date();
  const columns = [
    { header: 'Producto', key: 'product', width: 38 },
    { header: 'Presentacion', key: 'unit', width: 20 },
    ...data.locations.map(location => ({ header: location.name, key: `location_${location.id}`, width: 18 })),
    { header: 'Total', key: 'total', width: 16 },
    { header: 'Inventario anterior', key: 'previous', width: 22 },
    { header: 'Facturar', key: 'toInvoice', width: 18 },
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
  inventory.getCell(1, columns.length - 1).note = 'Consulte la hoja Comparacion para ver el ultimo conteo anterior.';
  inventory.getCell(1, columns.length).note = 'Consulte la hoja Comparacion; una diferencia no es necesariamente una venta.';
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
  countsSheet.getCell('F1').note = 'Anterior menos actual. Las entradas y otros ajustes tambien afectan la diferencia; debe revisarse antes de facturar.';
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
  compareSheet.getCell('E1').note = 'Anterior menos actual, no es automaticamente una venta. No se compara si cambiaron las ubicaciones del producto.';
  compareSheet.getCell('C1').note = latest ? `Conteo ${latest.id}: ${latest.createdAt.toISOString()}` : 'Todavia no hay conteos guardados.';
  compareSheet.getCell('D1').note = previous ? `Conteo ${previous.id}: ${previous.createdAt.toISOString()}` : 'Todavia no hay un conteo anterior.';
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
