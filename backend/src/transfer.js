const JSZip = require('jszip');
const { Prisma } = require('@prisma/client');

const models = ['Category', 'Supplier', 'Location', 'Product', 'ProductStock', 'Movement', 'InventoryCount', 'InventoryCountItem', 'InventoryReview', 'Invoice', 'InvoiceLine'];
const key = name => name[0].toLowerCase() + name.slice(1);
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });
const schemas = Object.fromEntries(Prisma.dmmf.datamodel.models.map(model => [model.name, model.fields.filter(field => field.kind !== 'object' && !(model.name === 'Movement' && field.name === 'userId'))]));
const enums = Object.fromEntries(Prisma.dmmf.datamodel.enums.map(item => [item.name, item.values.map(value => value.name)]));
const limit = 10 * 1024 * 1024;

function validateRecord(model, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw invalid('El archivo contiene registros inválidos.');
  const fields = schemas[model];
  if (Object.keys(record).some(name => !fields.some(field => field.name === name))) throw invalid('El archivo contiene campos desconocidos.');
  const result = {};
  for (const field of fields) {
    const value = record[field.name];
    if (value === null && !field.isRequired) { result[field.name] = null; continue; }
    if (value === undefined || value === null) throw invalid(`Falta ${field.name} en ${model}.`);
    if (field.kind === 'enum') { if (!enums[field.type]?.includes(value)) throw invalid(`Valor inválido en ${model}.`); }
    else if (field.type === 'Int') { if (!Number.isSafeInteger(value) || value < (field.name === 'creditDays' ? 0 : 1) || value > 2147483647) throw invalid(`Número inválido en ${model}.`); }
    else if (field.type === 'Boolean') { if (typeof value !== 'boolean') throw invalid(`Valor inválido en ${model}.`); }
    else if (field.type === 'String') {
      const max = field.nativeType?.[0] === 'Text' ? 65535 : Number(field.nativeType?.[1]?.[0] || 191);
      if (typeof value !== 'string' || value.length > max) throw invalid(`Texto inválido en ${model}.`);
    } else if (field.type === 'DateTime') {
      if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) || Number.isNaN(Date.parse(value))) throw invalid(`Fecha inválida en ${model}.`);
      result[field.name] = new Date(value); continue;
    } else if (field.type === 'Decimal') {
      const [precision, scale] = field.nativeType[1].map(Number);
      if (typeof value !== 'string' || !new RegExp(`^\\d{1,${precision - scale}}(?:\\.\\d{1,${scale}})?$`).test(value)) throw invalid(`Cantidad inválida en ${model}.`);
    }
    result[field.name] = value;
  }
  return result;
}

async function exportZip(db) {
  const data = await db.$transaction(async tx => {
    const records = {};
    for (const model of models) {
      const rows = await tx[key(model)].findMany();
      records[model] = model === 'Movement' ? rows.map(({ userId, ...record }) => record) : rows;
    }
    return records;
  }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
  const json = JSON.stringify({ format: 'rag-transfer', version: 1, exportedAt: new Date().toISOString(), records: data });
  if (Buffer.byteLength(json) > limit) throw invalid('Los datos superan el tamaño admitido para el traspaso.');
  const zip = new JSZip(); zip.file('datos.json', json);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > limit) throw invalid('Selecciona un archivo ZIP válido de hasta 10 MB.');
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch { throw invalid('No se pudo leer el ZIP.'); }
  const files = Object.values(zip.files);
  if (files.length !== 1 || files[0].dir || files[0].name !== 'datos.json' || files[0].unsafeOriginalName !== 'datos.json' || !Number.isSafeInteger(files[0]._data?.uncompressedSize) || files[0]._data.uncompressedSize > limit) throw invalid('El ZIP no tiene el formato de traspaso de Rancho Grande.');
  let archive;
  try { archive = JSON.parse(await files[0].async('string')); } catch { throw invalid('El contenido del ZIP está dañado.'); }
  if (archive?.format !== 'rag-transfer' || archive.version !== 1 || !archive.records || typeof archive.records !== 'object') throw invalid('Este archivo no es una versión compatible.');
  if (Object.keys(archive.records).some(model => !models.includes(model))) throw invalid('El archivo contiene datos desconocidos.');
  const records = {};
  for (const model of models) {
    if (!Array.isArray(archive.records[model]) || archive.records[model].length > 50000) throw invalid(`La sección ${model} es inválida.`);
    records[model] = archive.records[model].map(record => validateRecord(model, record));
  }
  const productIds = new Set(records.Product.map(item => item.id));
  const locationIds = new Set(records.Location.map(item => item.id));
  const totals = new Map();
  for (const stock of records.ProductStock) {
    if (!productIds.has(stock.productId) || !locationIds.has(stock.locationId)) throw invalid('Hay existencias sin producto o ubicación.');
    totals.set(stock.productId, (totals.get(stock.productId) || new Prisma.Decimal(0)).plus(stock.quantity));
  }
  if (records.Product.some(product => !(totals.get(product.id) || new Prisma.Decimal(0)).equals(product.stock))) throw invalid('Las existencias totales no coinciden con las ubicaciones.');
  return { records, exportedAt: archive.exportedAt, counts: Object.fromEntries(models.map(model => [model, records[model].length])) };
}

async function destinationEmpty(tx) {
  for (const model of models) if (await tx[key(model)].count()) return false;
  return true;
}

async function importData(db, records, userId) {
  return db.$transaction(async tx => {
    if (!(await destinationEmpty(tx))) throw Object.assign(new Error('La base de destino ya tiene datos. No se ha modificado nada.'), { statusCode: 409 });
    for (const model of models) {
      const rows = model === 'Movement' ? records[model].map(record => ({ ...record, userId })) : records[model];
      if (rows.length) await tx[key(model)].createMany({ data: rows });
    }
  }, { isolationLevel: 'Serializable', timeout: 120000 });
}
module.exports = { exportZip, readZip, destinationEmpty, importData };
