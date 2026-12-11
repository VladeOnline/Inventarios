const cors = require('cors');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const { swaggerSpec } = require('./docs/swagger');
const healthRoutes = require('./routes/health.routes');
const businessRoutes = require('./routes/business.routes');
const app = express();
app.use(cors());
// Los conteos incluyen una cantidad por cada combinación de producto y bodega.
app.use('/api/inventory-counts', express.json({ limit: '2mb' }));
app.use(express.json({ limit: '32kb' }));
app.use('/api/health', healthRoutes);
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use('/api', businessRoutes);
app.use((req, res) => res.status(404).json({ error: 'Not Found', message: 'Endpoint no encontrado.' }));
app.use((err, req, res, next) => {
  if (err.code === 'P2002') return res.status(409).json({ message: 'Ya existe un registro con ese identificador.' });
  if (err.code === 'P2003') return res.status(400).json({ message: 'La categoria o el proveedor no existe.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'JSON invalido.' });
  const status = err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Error interno del servidor.' : err.message });
});
module.exports = app;
