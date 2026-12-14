---
title: '12. Completing an Order'
sidebar:
  order: 12
---

After placing an order, a shopper should be able to refresh the confirmation page without
ordering a second tent. The demo keeps that order until the session ends or the server restarts.

## What you'll learn

- Recheck an order on the server, save it once, and redirect to a URL you can reload.
- Look up orders within the signed-in customer's history.

Start with your checkout from Chapter 11 or run `node checkpoints/create.ts forms-and-validation orders`
and open `.work/orders`. Stop the server while changing the routes.

## Show the final total

Open `orders.server.ts` and `components/OrderSummary.tsx` in your working copy.
The first keeps orders grouped by customer and assigns a random order ID. The second is an
ordinary component we can use with either the current cart or a saved order.

In `routes/review.tsx`, import `readCart` from `../cart.server` and replace the loader.
The customer layout already protects this page and the action we'll add next.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
export async function loader({ context }: LoaderArgs<Module>) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping, summary: await readCart(cart) }
}
```

## Turn the cart into an order

Add `action`, `Form` and `response` to the Waypoint import. Import `saveOrder` from
`../orders.server` and add `signedIn` to the session import. Insert this export after the loader.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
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
```

The button sends no prices, quantities or customer ID. We read the current cart again, using
the catalog's prices and checking for unavailable items. Our catalog has fixed sample stock.
It doesn't reserve units across shoppers. Editing the cart in another tab changes what gets
ordered, so a real store would also check that the shopper approved the latest version.

The last checks, save and cleanup run synchronously after the read. A second submission finds
an empty cart and goes to the account. This works in one process. A real checkout needs a
durable transaction and a way to recognize a repeated request.

Import `useFormStatus` from `react-dom` and `OrderSummary` from `../components/OrderSummary`.
Add this component above `Review`. Disabling the button gives immediate feedback. The server
checks still matter when two tabs are open.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
function OrderButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Placing order…' : 'Pay with WayPal'}</button>
}
```

Destructure `actions` alongside `data` in `Review`. Keep the shipping details. Insert the
following below the **Edit shipping** link, inside `main`.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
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
```

**Pay with WayPal** is simply the submit button. No payment service is involved.

## Give the receipt an address

In `routes.ts`, add the order route after `review` inside the customer layout. The protected
part of the tree should now look like this.

```ts title="routes.ts" checkpoint="completing-an-order"
layout('./routes/customer.tsx', [
  route('account', './routes/account.tsx'),
  route('checkout', './routes/checkout.tsx'),
  route('review', './routes/review.tsx'),
  route('orders/:orderId', './routes/order.tsx'),
]),
```

Create `routes/order.tsx`.

```tsx title="routes/order.tsx" checkpoint="completing-an-order"
import { Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'

import OrderSummary from '../components/OrderSummary'
import { ordersFor } from '../orders.server'
import { signedIn } from '../session.server'

type Module = typeof import('./order')

export function loader({ context, params }: LoaderArgs<Module>) {
  const customer = context.get(signedIn)
  const order = ordersFor(customer.id).find((item) => item.id === params.orderId)
  if (!order) return response({ order: null }, { status: 'not_found' })
  return { order }
}

export default function Confirmation({ data }: RouteProps<Module>) {
  const { order } = data
  return (
    <main className="page narrow">
      <title>Order | Waypoint Outfitters</title>
      {order ? (
        <>
          <h1>Order confirmed</h1>
          <p>Thanks, {order.shipping.name}. Your demo order is saved in this account.</p>
          <p className="receipt">Order {order.id}</p>
          <OrderSummary {...order} />
        </>
      ) : (
        <h1>Order not found</h1>
      )}
      <Link to="/account">All orders</Link>
    </main>
  )
}
```

The layout checks that a customer is signed in. We still need to check which orders
that customer can see. An order ID identifies a record. It doesn't grant permission to read it. The loader searches
only this customer's orders. An unknown ID and someone else's ID both get the same 404.

In `routes/account.tsx` import `ordersFor` from `../orders.server`. Replace the loader.

```tsx title="routes/account.tsx" checkpoint="completing-an-order"
export function loader({ context }: LoaderArgs<Module>) {
  const customer = context.get(signedIn)
  const orders = ordersFor(customer.id).map(({ id, subtotal }) => ({ id, subtotal }))
  return { name: customer.name, orders }
}
```

In `Account`, show the empty message only when there are no orders. Map the orders to
links, keeping the existing sign-out form. Each link uses the full ID in its URL and a
shorter label on screen. Here's the updated component.

```tsx title="routes/account.tsx" checkpoint="completing-an-order"
export default function Account({ data, actions }: RouteProps<Module>) {
  return (
    <main className="page narrow">
      <title>Account | Waypoint Outfitters</title>
      <h1>Welcome, {data.name}</h1>
      <p>Demo account for this session only.</p>
      <h2>Your orders</h2>
      {data.orders.length === 0 && <p>No orders yet.</p>}
      {data.orders.map((order) => (
        <p key={order.id}>
          <Link to="/orders/:orderId" params={{ orderId: order.id }}>
            Order {order.id.slice(0, 8)} · USD {(order.subtotal / 100).toFixed(2)}
          </Link>
        </p>
      ))}
      <div className="actions">
        <Link to="/cart">View cart</Link>
        <Form action={actions.leave}>
          <button>Sign out</button>
        </Form>
      </div>
    </main>
  )
}
```

## Try to order twice

Run `pnpm dev`. Sign in, add a tent, and use fictional shipping details. Open the review
in two tabs. Submit in one, then the other. Look for a zero cart count and a single entry
in your account. Refresh the confirmation URL. Sign in separately in a private window and
paste the URL there to check the 404.

A mutation changed the server's records. A redirect took us to a page that only reads them.
Compare your result with `node checkpoints/create.ts completing-an-order check-twelve`.

Continue to [13. Adding Redux](./adding-redux.md).
