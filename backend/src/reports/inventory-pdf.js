const PDFDocument = require('pdfkit');
const path = require('node:path');

const logo = path.join(__dirname, '../../assets/rag-byagro-logo.jpeg');
const formatNumber = value => Number(value).toLocaleString('es-CR', { maximumFractionDigits: 3 });
const formatDate = value => new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Costa_Rica' }).format(value);

async function createInventoryPdf(db, { locationId, lowStock = false } = {}) {
  const data = await db.$transaction(async tx => ({
    locations: await tx.location.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    products: await tx.product.findMany({ where: { active: true }, include: { stocks: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  }));
  const selectedLocation = locationId ? data.locations.find(location => location.id === locationId) : null;
  if (locationId && !selectedLocation) throw Object.assign(new Error('La ubicación seleccionada no existe o está inactiva.'), { statusCode: 404 });
  const locations = selectedLocation ? [selectedLocation] : data.locations;
  const products = lowStock ? data.products.filter(p => p.stock.lte(p.minimum)) : data.products;
  const rows = products.flatMap(product => (locations.length ? locations : [null]).map(location => ({
    code: product.code, name: product.name, unit: product.unit, location: location?.name || 'Sin ubicaciones',
    quantity: location ? product.stocks.find(stock => stock.locationId === location.id)?.quantity ?? 0 : 0,
    total: product.stock,
  })));
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: 'Inventario - Agrícola Rancho Grande', Author: 'Agrícola Rancho Grande' } });
  doc.registerFont('Report', require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'));
  doc.registerFont('ReportBold', require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'));
  const chunks = [];
  const result = new Promise((resolve, reject) => { doc.on('data', chunk => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const generatedAt = new Date();
  const widths = [75, 210, 95, 130, 100, 100];
  const labels = ['Código', 'Producto', 'Presentación', 'Ubicación', 'Existencia', 'Total general'];
  const startX = 36, rowWidth = widths.reduce((sum, width) => sum + width, 0), bottom = doc.page.height - 55;
  let y = 0;
  function header() {
    doc.rect(0, 0, doc.page.width, 72).fill('#174C37');
    doc.image(logo, startX, 10, { fit: [72, 50] });
    doc.fillColor('#ffffff').font('ReportBold').fontSize(17).text('INVENTARIO', 122, 16, { lineBreak: false });
    doc.font('Report').fontSize(10).text('Agrícola Rancho Grande', 122, 42, { lineBreak: false });
    doc.fillColor('#385948').fontSize(9).text(`Generado: ${formatDate(generatedAt)} · Hora de Costa Rica`, startX, 84);
    doc.text(`Ubicación: ${selectedLocation ? selectedLocation.name : 'Todas las ubicaciones activas'}   |   ${lowStock ? 'Solo existencias bajas o agotadas' : 'Todos los productos activos'}`, startX, 99, { width: rowWidth, lineBreak: false, ellipsis: true });
    doc.fontSize(8).text('Las alertas se calculan con el total general y el mínimo de cada producto.', startX, 114, { width: rowWidth });
    y = 134;
    doc.rect(startX, y, rowWidth, 24).fill('#276342');
    let x = startX; doc.fillColor('#ffffff').font('ReportBold').fontSize(9);
    labels.forEach((label, index) => { doc.text(label, x + 6, y + 7, { width: widths[index] - 12, lineBreak: false }); x += widths[index]; });
    y += 24;
  }
  header();
  if (!rows.length) { doc.fillColor('#385948').font('Report').fontSize(10).text('No hay productos para los filtros seleccionados.', startX + 6, y + 12); }
  rows.forEach((row, index) => {
    const values = [row.code, row.name, row.unit, row.location, formatNumber(row.quantity), formatNumber(row.total)];
    doc.font('Report').fontSize(9);
    const height = Math.max(25, ...values.map((value, i) => doc.heightOfString(String(value), { width: widths[i] - 12 }) + 12));
    if (y + height > bottom) { doc.addPage(); header(); }
    if (index % 2 === 0) doc.rect(startX, y, rowWidth, height).fill('#F2F7F3');
    let x = startX; doc.fillColor('#21382B').font('Report').fontSize(9);
    values.forEach((value, i) => { doc.text(String(value), x + 6, y + 6, { width: widths[i] - 12, height: height - 12, align: i >= 4 ? 'right' : 'left' }); x += widths[i]; });
    y += height;
  });
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) { doc.switchToPage(i); const margin = doc.page.margins.bottom; doc.page.margins.bottom = 0; doc.fillColor('#66796D').font('Report').fontSize(8).text(`RAG byAgro · Página ${i + 1} de ${pages.count}`, startX, doc.page.height - 25, { width: rowWidth, align: 'right', lineBreak: false }); doc.page.margins.bottom = margin; }
  doc.end();
  return result;
}
module.exports = { createInventoryPdf };
