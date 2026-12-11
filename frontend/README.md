# Frontend de Agrícola Rancho Grande

La interfaz usa React y Vite. Incluye inicio de sesión, inventario por ubicación, movimientos, revisiones de inventario, facturas internas, reportes y el asistente.

## Desarrollo local

Desde esta carpeta:

```sh
npm install
npm run dev
```

El frontend utiliza el backend local en el puerto 3000 mediante el proxy de Vite. La configuración del backend y la base de datos se explica en `../backend/README.md`.

## Comprobaciones

- `npm run build`: compila la aplicación.
- `npm run lint`: revisa el código con Oxlint.
- `node --test tests/*.test.js`: ejecuta las pruebas del frontend.

El asistente de Gemini requiere internet y una clave configurada en el backend. Las acciones propuestas por el chat se deben revisar y confirmar antes de guardarse.
