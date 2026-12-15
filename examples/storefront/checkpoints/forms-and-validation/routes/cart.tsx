import { action, Link, type LoaderArgs, response, type RouteProps, useAction } from '@reduxjs/waypoint'

import { readCart } from '../cart.server'
import { findProduct } from '../catalog.server'
import { shopper } from '../session.server'

type CartProps = RouteProps<typeof import('./cart')>

export function loader({ context }: LoaderArgs) {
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

type RowProps = {
  item: CartProps['data']['items'][number]
  update: CartProps['actions']['update']
}

function CartRow({ item, update }: RowProps) {
  const { product, quantity, lineCents } = item
  const { submit, pending, result } = useAction(update)

  function setQuantity(quantity: number) {
    return submit({ id: product.id, quantity })
  }

  return (
    <section className="line">
      <img src={product.image} alt="" width="100" height="84" />
      <Link to="/products/:productId" params={{ productId: product.id }}>
        {product.name}
      </Link>
      <div className="quantity">
        <button
          aria-label={'Decrease ' + product.name}
          disabled={pending || quantity === 1}
          onClick={() => setQuantity(quantity - 1)}
        >
          −
        </button>
        {pending ? 'Updating…' : quantity}
        <button aria-label={'Increase ' + product.name} disabled={pending} onClick={() => setQuantity(quantity + 1)}>
          +
        </button>
        <button disabled={pending} onClick={() => setQuantity(0)}>
          Remove
        </button>
      </div>
      <span>{product.inventory} available</span>
      <strong>{price.format(lineCents / 100)}</strong>
      <span role="status" hidden={pending}>
        {result?.status === 'invalid' && result.issues[0]?.message}
        {result?.status === 'failed' && 'Could not update this item.'}
        {result?.status === 'unanswered' && 'Refresh your cart to check the quantity.'}
      </span>
    </section>
  )
}

export default function Cart({ data, actions }: CartProps) {
  return (
    <main className="page">
      <title>Cart | Waypoint Outfitters</title>
      <h1>Shopping cart</h1>
      {data.items.length === 0 && <p>Your cart is empty.</p>}
      {data.items.map((item) => (
        <CartRow key={item.product.id} item={item} update={actions.update} />
      ))}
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
