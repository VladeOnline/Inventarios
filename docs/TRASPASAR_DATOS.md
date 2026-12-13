# Pasar datos entre dispositivos

La opción **Pasar datos** del modo local crea y carga un ZIP sin servidor ni Internet. Incluye productos, categorías, proveedores, ubicaciones, existencias, movimientos, conteos, revisiones y facturas de una copia local completa. No contiene contraseñas ni la clave de Gemini.

1. En el dispositivo de origen, entra en **Pasar datos** y elige **Descargar ZIP**. En Android se abre el selector para guardar o compartir el archivo.
2. Lleva el archivo al otro dispositivo por el medio que prefieras. Cada instalación conserva sus datos por separado.
3. En el destino, entra en **Pasar datos**, selecciona el archivo y pulsa **Revisar archivo**.
4. Comprueba el contenido y confirma la carga. Se sustituyen los datos del destino por la copia; no se combinan cambios independientes.
5. Si fue un error, usa **Deshacer última carga**. Se conserva una copia local de lo que se reemplazó y se puede volver a alternar.

La lectura valida el formato, los identificadores, referencias, cantidades y el saldo por ubicación. La sustitución y el respaldo anterior se guardan en una transacción. Si los datos cambian después de revisar el archivo, se debe volver a revisar antes de cargarlo. El ZIP está limitado a 10 MB y no está cifrado: mantenlo en un lugar seguro. La copia para deshacer vive en el propio dispositivo; también conviene conservar un ZIP en otro lugar, porque desinstalar la app puede eliminar el almacenamiento local.

El formato local `rag-local-transfer` es diferente al ZIP anterior del backend (`rag-transfer`); no son intercambiables. Una copia antigua incompleta con cambios locales no se exporta como copia completa hasta que se resuelva su migración. Esta función está probada con bases locales simuladas; la instalación de Android y el intercambio en dispositivos físicos aún requieren comprobación.

En una prueba en un teléfono se rechazó un ZIP al intentar llevar datos desde la computadora. El ZIP revisado en la computadora se cargó correctamente en una prueba aislada, pero no se pudo confirmar que fuera idéntico al recibido en el teléfono; el problema sigue pendiente de reproducción y diagnóstico en Android. El usuario informó que el traslado del teléfono a la computadora sí funcionó.
