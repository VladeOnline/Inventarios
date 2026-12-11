// Las cantidades se guardan como texto decimal para no perder precisión.
const validQuantity = /^[0-9]{1,11}(?:[.,][0-9]{1,3})?$/

export function quantityError(value, positive = false) {
  if (!value) return '' // El navegador muestra su mensaje para campos obligatorios.
  if (!validQuantity.test(value)) return 'Escribe una cantidad válida, con hasta 3 decimales y sin separadores de miles.'
  if (positive && !/[1-9]/.test(value)) return 'La cantidad debe ser mayor que cero.'
  return ''
}

export function normalizeQuantity(value) {
  return String(value).replace(',', '.')
}
