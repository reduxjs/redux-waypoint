import type { readCart } from './cart.server'
import type { Shipping } from './session.server'

import { randomUUID } from 'node:crypto'

type Order = Awaited<ReturnType<typeof readCart>> & { id: string; shipping: Shipping }

// Bucket by the server's customer ID. Only the customer's own orders are ever searched.
const history = new Map<string, Order[]>()

export function ordersFor(customerId: string) {
  return history.get(customerId) ?? []
}

export function saveOrder(customerId: string, shipping: Shipping, cart: Awaited<ReturnType<typeof readCart>>) {
  const order = { id: randomUUID(), shipping, ...cart }
  history.set(customerId, [order, ...ordersFor(customerId)])
  return order.id
}
