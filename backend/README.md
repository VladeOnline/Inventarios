# Backend de Agricola Rancho Grande

API Node/Express con Prisma y MySQL, en desarrollo en la rama `desarrollo-completo`. El frontend todavia utiliza datos de demostracion y no consume esta API.

## Preparacion local

1. Cree una base MySQL vacia de pruebas y un usuario con permisos sobre ella. En Windows, `scripts/setup-local-db.ps1` prepara una base local nueva y un usuario especifico; no lo ejecute de nuevo sobre una instalacion ya configurada.
2. Configure `DATABASE_URL` y `JWT_SECRET` en `backend/.env`. El secreto JWT debe ser aleatorio y tener al menos 32 caracteres. No comparta ni registre este archivo en Git.
3. Ejecute `npm install`, `npx prisma migrate deploy` y `npx prisma generate`.
4. Configure temporalmente en el entorno `ADMIN_EMAIL`, `ADMIN_NAME` y `ADMIN_PASSWORD` (al menos 12 caracteres), y ejecute `node scripts/create-admin.js`. El comando solo crea el primer administrador si no hay usuarios. Retire la contrasena del entorno al terminar.
5. Inicie con `npm start` o `npm run dev`. La documentacion interactiva esta en `http://localhost:3000/api/docs/`.

## Capacidades y permisos

El inicio de sesion entrega un JWT de ocho horas; se envia como `Authorization: Bearer <token>`. Al cambiar una contrasena o desactivar un usuario, sus tokens dejan de ser validos. El sistema esta pensado para una sola cuenta administradora, creada mediante el comando inicial; no ofrece gestion de usuarios adicionales. Esa cuenta puede mantener ubicaciones, categorias, proveedores y productos y registrar movimientos. Las rutas de catalogo modifican/desactivan registros sin eliminar el historial. El registro de movimientos se hace con una transaccion y un `requestId` unico para reintentos; no permite existencias negativas.

La API ofrece filtros de productos y movimientos por ubicacion, alertas de existencias, reportes de inventario y resumen por categoria, y descarga CSV con una fila por producto y ubicacion. La descarga Excel incluye inventario, conteos fisicos, comparacion, productos, movimientos, proveedores, categorias y ubicaciones. Cada movimiento requiere locationId. El asistente del servidor responde consultas programadas sobre alertas y movimientos recientes; no es un servicio de IA. El limitador de inicio de sesion vive en memoria de un solo proceso y debe sustituirse por uno compartido si se despliega en varias instancias.

## Reglas provisionales

El inventario se registra por ubicacion y presenta ademas un total general. Se crearon Casa, Orotina y Cooparroz (nombre como aparece en el Excel); pueden agregarse otras ubicaciones. Las presentaciones se registran como productos separados. La existencia minima es general por producto y esta regla se debe confirmar. Por validar con el propietario: entradas y salidas con cantidades decimales positivas; no se permite existencia negativa; el inventario inicia en cero y se aumenta mediante una entrada; el minimo se incluye en la alerta; un proveedor opcional por producto. Los movimientos son inmutables; aun no hay anulaciones ni costos historicos. Los precios y costos actuales permiten calcular el valor de existencias y la utilidad potencial de venderlas, no la utilidad efectivamente realizada.

## Pruebas y pendientes

`npm test` ejecuta pruebas unitarias. `npm run test:integration` crea y elimina sus propios registros temporales en la base indicada por `DATABASE_URL`; usar solo en una base de pruebas. Cubre autenticacion, catalogos, reportes, Excel, contrasenas, reintentos, salidas concurrentes, existencias por ubicacion y conteos fisicos.

Faltan validacion de reglas comerciales, seguridad revisada para produccion, respaldos y despliegue seguro, interfaz conectada, reportes/exportaciones acordados, PWA y cola offline en la interfaz, e integracion con un proveedor de IA. El asistente actual solo funciona conectado al backend. No usar con informacion comercial real hasta completar y validar estos puntos.

## Sincronizacion y documento recibido

`POST /api/sync/movements` acepta entre 1 y 100 movimientos con `requestId`, `productId`, `locationId`, `type` y `quantity`. Los procesa en orden, cada uno en su propia transaccion, y devuelve `applied`, `already_applied` o `rejected`; los rechazados deben mantenerse para revision. Si una respuesta falla o se pierde, el cliente debe reintentar con los mismos identificadores. Esta ruta por si sola no implementa la cola ni el modo offline en el navegador.

El archivo de inventario proporcionado contiene productos por presentacion, Casa, Orotina y Cooparroz, el total, inventario anterior y una diferencia denominada Facturar. El usuario indico que la diferencia representa unidades vendidas. Hay valores negativos y celdas anteriores vacias: no se importaron datos ni se crearon facturas o ventas automaticamente. El formato y requisitos de facturacion siguen pendientes.

## Conteos fisicos y Excel

`POST /api/inventory-counts` registra una observacion inmutable con `requestId`, nota opcional y `items` con producto, ubicacion y cantidad. Debe incluirse cada combinacion activa de producto y ubicacion, tambien las cantidades cero. El conteo no modifica los saldos; las diferencias deben revisarse antes de realizar ajustes. Reenviar el mismo requestId y contenido devuelve el mismo conteo; otro contenido produce conflicto. Las rutas GET permiten listar conteos y recuperar el detalle con su anterior.

`GET /api/reports/inventory.xlsx` requiere sesion y descarga un libro Excel con existencias actuales y hojas separadas que comparan los dos ultimos conteos fisicos. La diferencia es anterior menos actual y no implica por si sola una venta. Los totales no se comparan cuando cambia el conjunto de ubicaciones; productos nuevos o ubicaciones sin conteo anterior quedan sin comparacion. La hoja Inventario muestra saldos actuales, que pueden cambiar despues del conteo; la hoja Comparacion muestra totales historicos. Las columnas anteriores de Inventario quedan vacias para evitar mezclar saldos actuales con conteos de fechas distintas. Fechas de movimientos se exportan en UTC. Aun falta conectar el boton y la captura de conteos en el frontend, y definir como se confirman ajustes y facturas.
