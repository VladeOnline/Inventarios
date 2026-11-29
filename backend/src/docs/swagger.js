const swaggerJsdoc = require('swagger-jsdoc');
const endpoint = (summary, options = {}) => ({
  summary,
  ...(options.public ? { security: [] } : { security: [{ bearerAuth: [] }] }),
  ...(options.id ? { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }] } : {}),
  ...(options.body ? { requestBody: { required: true, content: { 'application/json': { schema: { $ref: `#/components/schemas/${options.body}` } } } } } : {}),
  responses: { 200: { description: 'Operacion completada' }, 201: { description: 'Registro creado' }, 400: { description: 'Datos invalidos' }, 401: { description: 'Autenticacion requerida' }, 403: { description: 'Permisos insuficientes' }, 404: { description: 'Registro no encontrado' }, 409: { description: 'Conflicto de datos o existencias' } },
});
const str = { type: 'string' };
const schema = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const definition = {
  openapi: '3.0.0',
  info: { title: 'Agricola Rancho Grande API', version: '0.2.0', description: 'API de inventario en desarrollo. Las reglas operativas deben validarse con el cliente.' },
  servers: [{ url: '/', description: 'Servidor actual' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      AssistantQuery: schema({ query: str }, ['query']),
      Login: schema({ email: { ...str, format: 'email' }, password: { ...str, format: 'password' } }, ['email', 'password']),
      PasswordChange: schema({ currentPassword: { ...str, format: 'password' }, newPassword: { ...str, format: 'password', minLength: 12 } }, ['currentPassword', 'newPassword']),
      Category: schema({ name: str }),
      Location: schema({ name: str, active: { type: 'boolean' } }),
      Supplier: schema({ name: str, contact: str, phone: str, email: { ...str, format: 'email' }, notes: str, active: { type: 'boolean' } }),
      Product: schema({ code: str, name: str, unit: str, categoryId: { type: 'integer' }, supplierId: { type: 'integer', nullable: true }, cost: { type: 'string', example: '12.50' }, price: { type: 'string', example: '18.00' }, minimum: { type: 'string', example: '3.000' }, active: { type: 'boolean' } }),
      Movement: schema({ requestId: { type: 'string', description: 'Identificador unico de la operacion para reintentos.' }, productId: { type: 'integer' }, locationId: { type: 'integer', description: 'Ubicacion donde se registra el movimiento.' }, type: { type: 'string', enum: ['ENTRY', 'EXIT'] }, quantity: { type: 'string', example: '1.000' }, note: { type: 'string', nullable: true } }, ['requestId', 'productId', 'locationId', 'type', 'quantity']),
      InventoryCount: schema({ requestId: str, note: str, items: { type: 'array', items: schema({ productId: { type: 'integer' }, locationId: { type: 'integer' }, quantity: { type: 'string', example: '3' } }, ['productId', 'locationId', 'quantity']) } }, ['requestId', 'items']),
      MovementBatch: schema({ movements: { type: 'array', minItems: 1, maxItems: 100, items: { $ref: '#/components/schemas/Movement' } } }, ['movements']),
    },
  },
  paths: {
    '/api/health': { get: endpoint('Estado tecnico', { public: true }) },
    '/api/auth/login': { post: endpoint('Iniciar sesion', { public: true, body: 'Login' }) },
    '/api/auth/me': { get: endpoint('Usuario de la sesion') },
    '/api/auth/change-password': { post: endpoint('Cambiar contrasena propia', { body: 'PasswordChange' }) },
    '/api/locations': { get: endpoint('Listar ubicaciones'), post: endpoint('Crear ubicacion', { body: 'Location' }) },
    '/api/locations/{id}': { patch: endpoint('Editar o desactivar ubicacion sin existencias', { id: true, body: 'Location' }) },
    '/api/categories': { get: endpoint('Listar categorias'), post: endpoint('Crear categoria', { body: 'Category' }) },
    '/api/categories/{id}': { patch: endpoint('Editar categoria', { id: true, body: 'Category' }) },
    '/api/suppliers': { get: endpoint('Listar proveedores'), post: endpoint('Crear proveedor', { body: 'Supplier' }) },
    '/api/suppliers/{id}': { patch: endpoint('Editar o desactivar proveedor', { id: true, body: 'Supplier' }) },
    '/api/products': { get: { ...endpoint('Listar productos'), parameters: ['search', 'categoryId', 'locationId', 'active', 'status'].map(name => ({ name, in: 'query', schema: { type: 'string' } })) }, post: endpoint('Crear producto', { body: 'Product' }) },
    '/api/products/{id}': { get: endpoint('Consultar producto', { id: true }), patch: endpoint('Editar o desactivar producto', { id: true, body: 'Product' }) },
    '/api/movements': { get: { ...endpoint('Listar movimientos'), parameters: ['productId', 'locationId', 'type', 'from', 'to', 'limit'].map(name => ({ name, in: 'query', schema: { type: 'string' } })) }, post: endpoint('Registrar entrada o salida', { body: 'Movement' }) },
    '/api/inventory-counts': { get: endpoint('Listar conteos fisicos'), post: { ...endpoint('Guardar conteo fisico', { body: 'InventoryCount' }), description: 'Guarda una observacion completa sin cambiar existencias. Incluya todos los productos y ubicaciones activos, con ceros explicitos.' } },
    '/api/inventory-counts/{id}': { get: endpoint('Consultar conteo y anterior', { id: true }) },
    '/api/sync/movements': { post: { ...endpoint('Sincronizar movimientos pendientes', { body: 'MovementBatch' }), description: 'Cada movimiento se procesa individualmente, en orden. Reintente con el mismo requestId; revise los movimientos rechazados.' } },
    '/api/reports/inventory.xlsx': { get: endpoint('Descargar inventario y catalogos en Excel') },
    '/api/reports/inventory.csv': { get: endpoint('Descargar inventario por ubicacion en CSV') },
    '/api/reports/inventory': { get: endpoint('Inventario con costos y utilidad potencial') },
    '/api/assistant/query': { post: endpoint('Consultas basicas mediante reglas', { body: 'AssistantQuery' }) },
    '/api/reports/categories': { get: endpoint('Indicadores por categoria') },
    '/api/reports/summary': { get: endpoint('Resumen de inventario') },
  },
};
const swaggerSpec = swaggerJsdoc({ definition, apis: [] });
module.exports = { swaggerSpec };
