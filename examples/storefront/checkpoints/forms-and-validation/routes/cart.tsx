import { action, Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'
import { useState } from 'react'

import { readCart } from '../cart.server'
import { findProduct } from '../catalog.server'
import { shopper } from '../session.server'

type Module = typeof import('./cart')

export function loader({ context }: LoaderArgs<Module>) {
  return readCart(context.get(shopper).cart)
}

export const actions = {
  update: action({
    async handler(input: { id: string; quantity: number }, { context }) {
      const product = typeof input?.id === 'string' && (await findProduct(input.id))
      const cart = context.get(shopper).cart
      if (
        !product ||
        !cart.has(product.id) ||
        !Number.isInteger(input.quantity) ||
        input.quantity < 0 ||
        input.quantity > product.inventory
      ) {
        return response(
          { issues: [{ message: 'Use a whole number within available stock. Try decreasing the quantity.' }] },
          { status: 'unprocessable_content' },
        )
      }

      if (input.quantity === 0) cart.delete(product.id)
      else cart.set(product.id, input.quantity)
    },
  }),
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Cart({ data, actions }: RouteProps<Module>) {
  const [message, setMessage] = useState('')

  async function update(id: string, quantity: number) {
    try {
      const result = await actions.update({ id, quantity })
      if (result.status === 'invalid') {
        setMessage(result.issues[0]?.message ?? 'Check the quantity.')
      } else if (result.status === 'failed') {
        setMessage('The change failed. Refresh your cart before trying again.')
      } else if (result.status === 'success') {
        setMessage('Cart updated.')
      }
    } catch {
      setMessage('No answer arrived. Check your cart before trying again.')
    }
  }

  return (
    <main className="page">
      <title>Cart | Waypoint Outfitters</title>
      <h1>Shopping cart</h1>
      {data.items.length === 0 && <p>Your cart is empty.</p>}
      {data.items.map(({ product, quantity, lineCents }) => (
        <section className="line" key={product.id}>
          <img src={product.image} alt="" width="100" height="84" />
          <Link to="/products/:productId" params={{ productId: product.id }}>
            {product.name}
          </Link>
          <div className="quantity">
            <button
              aria-label={'Decrease ' + product.name}
              disabled={quantity === 1}
              onClick={() => update(product.id, quantity - 1)}
            >
              −
            </button>
            {quantity}
            <button aria-label={'Increase ' + product.name} onClick={() => update(product.id, quantity + 1)}>
              +
            </button>
            <button onClick={() => update(product.id, 0)}>Remove</button>
          </div>
          <span>{product.inventory} available</span>
          <strong>{price.format(lineCents / 100)}</strong>
        </section>
      ))}
      <p role="status">{message}</p>
      <p className="price">Subtotal {price.format(data.subtotal / 100)}</p>
      <div className="actions">
        {data.items.length > 0 && (
          <Link to="/checkout" className="shop-link">
            Checkout
          </Link>
        )}
        <Link to="/products">Continue shopping</Link>
      </div>
    </main>
  )
}
