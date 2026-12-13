const express = require('express');
const db = require('../db');
const { exportZip, readZip, destinationEmpty, importData } = require('../transfer');
const router = express.Router();

router.get('/export', async (req, res) => {
  const zip = await exportZip(db);
  res.set('Cache-Control', 'no-store');
  res.attachment('rancho-grande-traspaso.zip');
  res.type('application/zip').send(zip);
});

router.post('/preview', async (req, res) => {
  const archive = await readZip(req.body);
  const empty = await destinationEmpty(db);
  res.set('Cache-Control', 'no-store');
  res.json({ counts: archive.counts, exportedAt: archive.exportedAt, destinationEmpty: empty });
});

router.post('/import', async (req, res) => {
  const archive = await readZip(req.body);
  try { await importData(db, archive.records, req.user.id); }
  catch (error) {
    if (error.statusCode) throw error;
    if (['P2002', 'P2003', 'P2025'].includes(error.code)) throw Object.assign(new Error('El archivo contiene datos repetidos o referencias inválidas. No se guardó ningún cambio.'), { statusCode: 400 });
    throw error;
  }
  res.json({ message: 'Datos cargados correctamente.', counts: archive.counts });
});
module.exports = router;
