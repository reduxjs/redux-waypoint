import type { Catalog, Product } from './products-api'

/** The sample catalog. Only the server has it, as it would have a product database. */
const products: readonly Product[] = [
  { id: 'kettle', name: 'Kettle', price: 39, watts: 2200, capacity: '1.7 L' },
  { id: 'toaster', name: 'Toaster', price: 49, watts: 900, capacity: '2 slices' },
  { id: 'blender', name: 'Blender', price: 89, watts: 1000, capacity: '1.5 L' },
  { id: 'coffee-maker', name: 'Coffee maker', price: 129, watts: 1450, capacity: '12 cups' },
]

export const sampleCatalog: Catalog = {
  async list() {
    return products.map(({ id, name }) => ({ id, name }))
  },
  async find(id) {
    return products.find((product) => product.id === id)
  },
}
