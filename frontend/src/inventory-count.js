import { normalizeQuantity, quantityError } from './quantity.js'

export function prepareCount(products, locations, values) {
  const items = []
  let complete = 0
  let firstError = null
  for (const [productIndex, product] of products.entries()) {
    for (const location of locations) {
      const value = values[`${product.id}:${location.id}`] ?? ''
      const error = value === '' ? 'Indica la cantidad, incluso si es cero.' : quantityError(value)
      if (error) firstError ??= { productIndex, product, location, message: error }
      else { complete++; items.push({ productId: product.id, locationId: location.id, quantity: normalizeQuantity(value) }) }
    }
  }
  return { items, complete, total: products.length * locations.length, firstError }
}
