# Funcionamiento local y traspaso manual

La aplicación debe tener una instalación y datos propios en Windows y en Android. No se usará un servidor compartido para sincronizar dispositivos: el traslado será manual mediante un ZIP completo, incluso sin Internet. El ZIP representa una copia en un momento concreto y no combina cambios independientes. Antes de reemplazar información en un dispositivo, habrá que mostrar el contenido, advertir que los cambios existentes podrían perderse y conservar una copia recuperable.

Gemini debe funcionar desde el dispositivo que tenga Internet y esté configurado. La clave no debe incluirse en el código distribuido ni en el ZIP de datos. La conexión a Internet, por sí sola, no debe enviar ni reemplazar información del inventario.

## Estado actual

La implementación incluye almacenamiento en IndexedDB con productos, categorías, proveedores y ubicaciones; movimientos, conteos y revisiones; registros de facturas; y reportes PDF, Excel y CSV creados localmente. Se puede iniciar una instalación vacía con un acceso local o preparar una copia desde el servidor anterior. Una copia local completa pasa a ser la fuente de información del dispositivo: no se envía ni reemplaza automáticamente al volver Internet.

Una cuenta del servidor anterior puede preparar acceso local al iniciar sesión correctamente; la contraseña no se guarda, solo un verificador con sal. El almacenamiento de datos no está cifrado por esta función. La actualización de la base experimental conserva sus registros; si una versión antigua ya tiene cambios locales, no se completan sus catálogos e historiales sobrescribiéndolos y algunas funciones permanecen deshabilitadas hasta contar con una migración segura.

**Esta implementación sigue en desarrollo.** El modo local incluye ZIP sin servidor, con revisión previa y respaldo local para deshacer la última carga. Gemini admite una clave introducida en cada sesión, conservada en memoria, con autorización antes de enviar consultas y opción separada para compartir inventario; todavía necesita pruebas contra el servicio real en cada plataforma. La recomendación de Google para producción es mantener las claves fuera del cliente mediante un backend; el modo sin servidor utiliza una clave propia del dispositivo y no protege contra un dispositivo o extensión comprometidos. Faltan pruebas completas de la interfaz y de persistencia y descarga de archivos en Android y Windows instalados. La cuenta y los datos locales todavía dependen del almacenamiento del navegador o del entorno que aloje la aplicación.

`frontend/android/` es un proyecto de Capacitor, no una aplicación Android terminada. Tampoco existe todavía un instalador autónomo de Windows. No deben usarse estas pruebas como único almacenamiento de información comercial.

## Trabajo pendiente

- Completar la migración segura para instalaciones con datos locales antiguos o incompletos, y comprobar todas las reglas en los entornos instalados.
- Probar el intercambio ZIP en ambos sentidos sin Internet en Android y Windows físicos, y resolver la migración de ZIP anteriores del backend.
- Crear un inicio de sesión local apropiado y definir almacenamiento seguro de las credenciales de Gemini en cada plataforma. No transferir credenciales en el ZIP.
- Preparar las aplicaciones instalables de Android y Windows y comprobarlas en dispositivos reales. La carpeta de datos de una aplicación puede eliminarse al desinstalarla; se necesitan respaldos externos.
- Mantener la información ya guardada durante la transición y migrarla únicamente mediante un proceso explícito y comprobado.

IndexedDB se usa en el prototipo; no es SQLite. Su persistencia depende del entorno y no cifra los datos por sí sola.
