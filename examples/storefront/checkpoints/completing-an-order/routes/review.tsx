import { action, Form, Link, type LoaderArgs, redirect, response, type RouteProps } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'

import { readCart } from '../cart.server'
import OrderSummary from '../components/OrderSummary'
import { saveOrder } from '../orders.server'
import { requireCustomer, shopper, signedIn } from '../session.server'

type Module = typeof import('./review')

export const middleware = [requireCustomer]

export async function loader({ context }: LoaderArgs<Module>) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping, summary: await readCart(cart) }
}

export const actions = {
  place: action({
    async handler(_input: undefined, { context }) {
      const customer = context.get(signedIn)
      const session = context.get(shopper)
      const summary = await readCart(session.cart)

      // Check and consume this checkout together, with no further await.
      if (session.customer !== customer || !session.shipping || !session.cart.size) return redirect('/account')
      if (
        summary.items.length !== session.cart.size ||
        summary.items.some(({ product, quantity }) => quantity < 1 || quantity > product.inventory)
      ) {
        return response(
          { issues: [{ message: 'Stock changed. Please update your cart.' }] },
          { status: 'unprocessable_content' },
        )
      }

      const orderId = saveOrder(customer.id, session.shipping, summary)
      session.cart.clear()
      delete session.shipping
      return redirect('/orders/:orderId', { params: { orderId } })
    },
  }),
}

function OrderButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Placing order…' : 'Pay with WayPal'}</button>
}

export default function Review({ data, actions }: RouteProps<Module>) {
  const address = data.shipping
  return (
    <main className="page narrow">
      <title>Review order | Waypoint Outfitters</title>
      <h1>Review order</h1>
      <h2>Ship to</h2>
      <p>
        {address.name} · {address.email}
      </p>
      <p>
        {address.street}, {address.city}, {address.region} {address.postal}
      </p>
      <Link to="/checkout">Edit shipping</Link>
      <OrderSummary {...data.summary} />
      <p>Demo order only. No money will change hands.</p>
      <Form action={actions.place}>
        {(result) => (
          <>
            <div className="actions">
              <OrderButton />
              <Link to="/cart">Edit cart</Link>
            </div>
            {result?.status === 'invalid' && <p role="alert">{result.issues[0]?.message}</p>}
            {(result?.status === 'failed' || result?.status === 'unanswered') && (
              <p role="alert">Check your orders before trying again.</p>
            )}
          </>
        )}
      </Form>
    </main>
  )
}
