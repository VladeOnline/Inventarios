# Analisis de ejemplo de factura del cliente

Fuente: ejemplo PDF proporcionado por el usuario, de una pagina, con fecha de emision de septiembre de 2026. Este documento registra observaciones para el analisis; no constituye una especificacion fiscal ni incorpora datos personales o comerciales de la factura de ejemplo.

## Lo que se observa

- El documento se identifica como factura electronica y muestra version 4.4, numero consecutivo, clave numerica y fecha y hora de emision.
- Incluye informacion del emisor y del receptor: nombre, identificacion, direccion, telefono y correo.
- Incluye condicion de venta a credito, plazo de credito y medio de pago. Estos valores corresponden al ejemplo; no implican que toda factura deba llevar credito.
- Cada linea presenta codigo, descripcion, cantidad, unidad de medida, precio unitario, descuento, subtotal e impuesto.
- Presenta subtotal neto, total de impuestos, total de la factura, monto en letras y notas.
- El documento menciona un servicio externo de facturacion. El PDF no demuestra que la aplicacion de Rancho Grande tenga acceso a ese servicio o pueda emitir comprobantes por si sola.

## Relacion con inventario

La hoja de inventario compartida anteriormente contiene existencias por ubicacion y una columna Facturar calculada como inventario anterior menos inventario actual. El usuario indico que la diferencia representa unidades vendidas. Sin embargo, entradas, ajustes u otras operaciones entre conteos pueden afectar esa diferencia; por ello el sistema debe permitir revisarla antes de asociarla a una venta o factura. Las diferencias negativas o sin conteo anterior no se convertiran automaticamente en ventas.

## Por confirmar con el cliente

1. El usuario solicito ambas opciones: registrar facturas emitidas externamente y poder emitir facturas electronicas desde la aplicacion.
2. Si debe conservar una referencia, adjuntar el PDF/XML existente o integrarse con el servicio que usa el cliente, y que capacidades de integracion estan disponibles.
3. Datos exactos del cliente y producto necesarios, codigo usado, moneda, cantidades, precios, descuentos, impuestos y reglas de redondeo.
4. El usuario indico que depende de cada factura si la salida ya esta registrada. Se necesita elegir por factura como tratar el inventario y definir como vincular cada linea con productos, ubicaciones y movimientos existentes para evitar descuentos duplicados. Los detalles de vinculacion y correccion siguen pendientes.
5. Como manejar documentos a credito, plazo, estado de pago, anulaciones, correcciones y casos sin conexion.
6. Si la empresa necesita el mismo diseno visual o solamente datos equivalentes y exportacion.
7. El alcance de los comprobantes electronicos, ambiente de pruebas, credenciales y validaciones aplicables; verificar la normativa y documentacion oficial vigente antes de disenar emision fiscal.

## Estado de implementacion

La muestra es evidencia de requerimientos, no una factura creada por el sistema. Se preparo un primer registro local para borradores y referencias de comprobantes externos, con lineas, descuentos e impuestos proporcionados manualmente. La interfaz permite guardar y consultar registros. No verifica el estado fiscal, no adjunta PDF/XML, no modifica inventario y no incluye cobros. No hay emision fiscal ni integracion con proveedor o Hacienda. Las reglas de calculo, credito y existencias requieren validacion.

## Fuentes oficiales consultadas

- Portal de Hacienda, anexos y estructuras: https://atv.hacienda.go.cr/ATV/ComprobanteElectronico/frmAnexosyEstructuras.aspx
- API de comprobantes: https://www.hacienda.go.cr/docs/ComprobantesElectronicosAPI.html
- Anexos y estructuras 4.4, firma y conexion: https://www.hacienda.go.cr/docs/ANEXOS_Y_ESTRUCTURAS_V4.4.pdf

La recepcion de un comprobante no equivale a aceptacion: debe consultarse su respuesta. Antes de implementar y habilitar emision real deben revisarse requisitos actuales, credenciales, firma, numeracion, secuencia de contingencia, condiciones comerciales y ambiente de pruebas. No solicitar credenciales ni certificados por chat.

## Decision informada por el usuario

El descuento de existencias al registrar una factura depende de cada factura. El registro local actual no descuenta automaticamente y todavia no permite elegir ni vincular una salida existente. Se requiere disenar y probar el flujo antes de habilitar descuentos desde facturas.
