---
name: diseno-ui
description: "Diseña o rediseña interfaces de una app o sitio directamente en su código: pantallas, componentes, paneles, formularios y páginas responsive. Úsala para mejorar la presentación visual, implementar una referencia o revisar la usabilidad de una interfaz. No es para cambios de backend ni para crear logos o piezas gráficas."
---

# Diseño de interfaces dentro del proyecto

## Lee primero la interfaz real

Identifica la pantalla o el flujo solicitado y su acción principal. Revisa la ruta, los componentes vecinos, los estilos compartidos y los recursos existentes. Si puedes abrir la vista, revísala antes de editar. Si el proyecto aún no tiene interfaz, toma como base el propósito, el público y la plataforma descritos por el usuario.

Distingue el modo que pidió el usuario: **proponer** (solo propuestas), **revisar** (hallazgos y correcciones concretas) o **implementar** (cambios en el código). Cuando el pedido sea amplio y permita avanzar, empieza por una pantalla que represente el producto en lugar de rediseñar todo el repositorio de una vez.

## Elige una dirección que sirva a la tarea

- Define un foco visual y una estructura que guíe hacia la acción principal. Usa tipografía, espacio, tamaño y posición antes de añadir decoración. Reserva el acento más visible para lo que de verdad requiera atención.
- Adapta el diseño al uso: un panel de trabajo debe ayudar a comparar y decidir; un formulario debe hacer evidente qué completar y cómo corregir un error; una página de presentación puede usar una composición más expresiva para contar una historia. No conviertas cada sección en una cuadrícula de tarjetas por defecto.
- Si hay una referencia, identifica qué se quiere trasladar de ella (composición, ritmo, tono o interacción). Respeta la marca y los patrones que el proyecto ya usa. Si no existe un sistema definido, elige una dirección concreta y usa un conjunto pequeño de variables reutilizables.
- No inventes testimonios, cifras, enlaces ni funciones para llenar espacios. Usa texto útil y recursos existentes. Si necesitas datos de demostración, sepáralos de los datos reales y etiquétalos como ejemplos.

## Implementa y comprueba

- Trabaja con el framework, componentes y convenciones que ya están en el repo. Evita agregar dependencias o reemplazar componentes compartidos si un cambio local resuelve el pedido. Conserva rutas, acciones, datos y lógica de negocio salvo que el usuario pida cambiarlos.
- Ajusta el orden, la densidad y la navegación para pantallas estrechas, no solo el tamaño de fuente. Mantén etiquetas visibles cuando ayuden a entender la acción. Comprueba foco de teclado, legibilidad y contraste. Para animaciones, respeta la preferencia de movimiento reducido.
- Considera los estados que realmente existen en el flujo: carga, vacío, error, éxito y deshabilitado, según corresponda. Verifica que expresen qué pasó y qué puede hacer la persona; no dependas solo del color para indicarlo.
- Si tienes herramientas para verlo, prueba la vista en ancho móvil y escritorio con texto y datos representativos. Recorre la acción principal y busca desbordes o controles que pierdan su función. Ejecuta las comprobaciones del proyecto que estén disponibles. Si no pudiste abrir una vista, indícalo; compilar no equivale a comprobar el diseño.

Al terminar, señala la decisión visual más importante, la pantalla modificada y lo que comprobaste. Si el usuario quiere comparar propuestas, explica la diferencia concreta entre ellas y recomienda una según el uso.
