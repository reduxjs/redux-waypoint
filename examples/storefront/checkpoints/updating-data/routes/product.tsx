import { action, Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'
import { useState } from 'react'

import { findProduct } from '../catalog.server'
import { shopper } from '../session.server'

type Module = typeof import('./product')

export async function loader({ params }: LoaderArgs<Module>) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return { product }
}

export const actions = {
  add: action({
    async handler(quantity: number, { params, context }) {
      const product = params.productId && (await findProduct(params.productId))
      if (!product) return response({ issues: [{ message: 'Unknown product.' }] }, { status: 'unprocessable_content' })

      const { cart } = context.get(shopper)
      const current = cart.get(product.id) ?? 0
      if (!Number.isInteger(quantity) || quantity < 1 || current + quantity > product.inventory) {
        return response(
          { issues: [{ message: 'Check the quantity and available stock.' }] },
          { status: 'unprocessable_content' },
        )
      }

      cart.set(product.id, current + quantity)
    },
  }),
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductPage({ data, actions }: RouteProps<Module>) {
  const [message, setMessage] = useState('')

  async function addOne() {
    const result = await actions.add(1)
    setMessage(result.status === 'success' ? 'Added to cart.' : 'Could not add this item.')
  }

  const { product } = data
  if (!product) {
    return (
      <main className="page">
        <title>Product not found</title>
        <h1>Product not found</h1>
        <Link to="/products">Back to catalog</Link>
      </main>
    )
  }

  return (
    <main className="page">
      <title>{product.name}</title>
      <Link to="/products">Back to catalog</Link>
      <article className="detail">
        <img src={product.image} alt="" width="240" height="200" />
        <div>
          <p>{product.category}</p>
          <h1>{product.name}</h1>
          <p className="price">{price.format(product.priceCents / 100)}</p>
          <p>{product.description}</p>
          <p>{product.inventory > 0 ? 'In stock' : 'Out of stock'}</p>
          <button disabled={!product.inventory} onClick={addOne}>
            Add to cart
          </button>
          <p role="status">{message}</p>
        </div>
      </article>
    </main>
  )
}
