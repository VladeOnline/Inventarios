const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const offset = 6 * 60 * 60 * 1000; // Costa Rica: UTC-6, no daylight saving time.
const utc = (year, month, day) => new Date(Date.UTC(year, month, day) + offset);
const format = date => new Intl.DateTimeFormat('es-CR', { timeZone: 'America/Costa_Rica', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);

function movementPeriod(input, now = new Date()) {
  const query = normalize(input);
  const local = new Date(now.getTime() - offset);
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  let start, end;
  const range = query.match(/\b(?:del?|desde)\s+(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\s+(?:al?|hasta)\s+(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  if (range) {
    const validDate = (day, month, year) => { const dt = new Date(Date.UTC(year, month - 1, day)); return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day; };
    const [, d1, m1, y1, d2, m2, y2] = range.map(Number);
    if (!validDate(d1, m1, y1) || !validDate(d2, m2, y2)) return { error: 'Las fechas no son válidas. Usa, por ejemplo, del 01/12/2026 al 15/12/2026.' };
    start = utc(y1, m1 - 1, d1); end = utc(y2, m2 - 1, d2 + 1);
    if (start >= end) return { error: 'La fecha inicial debe ser anterior o igual a la final.' };
  } else if (/\bhoy\b/.test(query)) { start = utc(y, m, d); end = utc(y, m, d + 1); }
  else if (/\bayer\b/.test(query)) { start = utc(y, m, d - 1); end = utc(y, m, d); }
  else if (/\besta semana\b/.test(query)) { const weekday = local.getUTCDay(); start = utc(y, m, d - ((weekday + 6) % 7)); end = utc(y, m, d + 1); }
  else if (/\bsemana pasada\b/.test(query)) { const weekday = local.getUTCDay(); const monday = d - ((weekday + 6) % 7); start = utc(y, m, monday - 7); end = utc(y, m, monday); }
  else if (/\beste mes\b/.test(query)) { start = utc(y, m, 1); end = utc(y, m, d + 1); }
  else {
    const match = query.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(\d{4}))?\b/);
    if (match) { const year = match[2] ? Number(match[2]) : y; const month = months.indexOf(match[1]); start = utc(year, month, 1); end = utc(year, month + 1, 1); }
  }
  if (!start) {
    if (/\b(fecha|semana|mes|ano|dia|entre|desde|hasta|del|al)\b|\d{1,2}[\/-]\d{1,2}/.test(query)) return { error: 'No entendí el período. Prueba «hoy», «esta semana», «noviembre de 2026» o «del 01/12/2026 al 15/12/2026».' };
    return null;
  }
  return { start, end, label: `${format(start)} al ${format(new Date(end.getTime() - 1))}` };
}

function matchProducts(input, products) {
  const query = ` ${normalize(input).replace(/[^a-z0-9]+/g, ' ')} `;
  return products.filter(product => {
    const names = [product.name, product.code].map(value => normalize(value).replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean);
    return names.some(name => query.includes(` ${name} `) || name.split(' ').some(word => word.length >= 4 && query.includes(` ${word} `)));
  });
}
module.exports = { movementPeriod, matchProducts, normalize };
