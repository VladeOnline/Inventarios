# Movimiento en Rancho Grande

La interfaz usa movimientos breves y tranquilos para confirmar acciones y dar contexto. No dependen de las animaciones para comunicar errores, estados o información del inventario. Los valores se definen en `frontend/src/motion.css`.

| Valor | Duración | Uso |
| --- | --- | --- |
| `--motion-instant` | 0 ms | Cambios inmediatos, como selección y colores de estado. |
| `--motion-fast` | 100 ms | Desplazamientos pequeños en botones y salida de avisos. |
| `--motion-base` | 200 ms | Entrada inicial de la pantalla y entrada de avisos. |
| `--motion-slow` | 300 ms | Reservado para superficies grandes que se añadan en el futuro. |

Las curvas son `--motion-enter` para entrar, `--motion-exit` para salir y `--motion-move` para desplazamientos en pantalla. La salida de avisos es más rápida que su entrada.

| Elemento | Propiedad | Duración y curva |
| --- | --- | --- |
| Contenido principal al montar la aplicación | Opacidad y desplazamiento de 6 px | Base / entrada |
| Botones y accesos rápidos | Desplazamiento pequeño al interactuar | Rápido / movimiento |
| Aviso flotante, si se utiliza | Opacidad y desplazamiento | Entrada base / entrada; salida rápida / salida |
| Navegación, campos, estados, login y asistente | Sin transición | Cambio inmediato |

Las transiciones animan solo `transform` y `opacity`. Los cambios de color y el foco se muestran inmediatamente. No se usan animaciones decorativas continuas ni se escalonan los elementos actuales; si se incorpora una lista animada en el futuro, priorizar la acción principal y limitar a cinco los elementos que se muevan por separado.

Cuando el dispositivo solicita movimiento reducido, se desactivan estas animaciones y desplazamientos. Los cambios de color, el foco y los mensajes permanecen visibles. Esta preferencia debe verificarse en el navegador y los dispositivos antes de la entrega.
