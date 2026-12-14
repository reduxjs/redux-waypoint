import { listProducts } from './catalog.server'

export type Cart = Map<string, number>

export function countItems(cart: Cart) {
  return [...cart.values()].reduce((total, quantity) => total + quantity, 0)
}

/** Price every line from the catalog, even when the client already displayed a total. */
export async function readCart(cart: Cart) {
  const products = await listProducts()
  const items = products
    .filter((product) => cart.has(product.id))
    .map((product) => {
      const quantity = cart.get(product.id) ?? 0
      return { product, quantity, lineCents: product.priceCents * quantity }
    })

  const subtotal = items.reduce((sum, item) => sum + item.lineCents, 0)
  return { items, subtotal }
}
