---
title: '12. Completing an Order'
description: >-
  Save the order, empty the cart, and display a receipt at a URL only the customer who placed the
  order can open.
sidebar:
  order: 12
---

Robin's ready to place an order. We'll show the contents of the cart and the total on the review
page, then show the same items and total on the receipt. There's a catch. By the time we display the
receipt, the cart should be empty.

Let's decide which information to save when Robin clicks the button, give the receipt its own URL
and make sure only the customer who placed the order can open it.

Continue from Chapter 11, or run `node checkpoints/create.ts forms-and-validation orders` and open
`.work/orders`. Stop the dev server while we change the routes.

## Show the final total

Open the starter's `components/OrderSummary.tsx`. The props type,
`Awaited<ReturnType<typeof readCart>>`, might look a little intimidating. Read it from the inside
out. What does `readCart` return? A promise. What do we get when we await it? The items and subtotal
we displayed on the cart page in Chapter 6. We can pass that same result straight to this component.

In `routes/review.tsx`, import `readCart` from `../cart.server` and replace the loader.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
export async function loader({ context }: LoaderArgs) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping, summary: await readCart(cart) }
}
```

We'll use `OrderSummary` twice, once with this loader's data and once with a copy we save when Robin
places the order. Open `orders.server.ts` to see how the starter keeps those copies. Each customer
has a list of orders, and `saveOrder` assigns a new ID to each one.

## Turn the cart into an order

It's tempting to send the items and the total we just displayed back to the server when Robin clicks
the button. But how would the server know if someone had edited the price? Even if nobody touched
it, the store could have run out of tents while Robin was deciding.

We already have everything we need on the server. The customer layout tells us who's signed in. The
session holds the address and cart. We can read the catalog again when we get the request.

In `routes/review.tsx`, add `action`, `Form` and `response` to the Waypoint import. Import
`saveOrder` from `../orders.server` and add `signedIn` to the import from `../session.server`.
Insert this action after the loader.

<!-- oxfmt-ignore -->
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

Notice where the last `await` is. While we're reading the cart, another request could finish placing
the order. When we get back, we check that the same customer is still signed in and that there's
still a checkout to complete. Then we check the items and quantities, save the order and clear the
cart and shipping details without pausing again. A second submission for that checkout will find an
empty cart.

That's enough for our single server process. The sample stock is fixed, and we order whatever is in
the cart when we read it. A real store would also verify that the shopper approved the latest cart,
reserve stock and save the order in a transaction, and recognize a repeat submission across servers.

### Let Robin place the order

Import `useFormStatus` from `react-dom` and the default export `OrderSummary` from
`../components/OrderSummary`. Add this component above `Review`.

```tsx title="routes/review.tsx" checkpoint="completing-an-order"
function OrderButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Placing order…' : 'Pay with WayPal'}</button>
}
```

**Pay with WayPal** is just the label on our demo button. All it does is submit the order to our own
action. There's no payment service involved.

Destructure `actions` alongside `data` in `Review`. Keep the address and add this below the **Edit
shipping** link, inside `main`.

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

Remember the `unanswered` result from Chapter 7? This is a particularly good example of why we'd
want to check before trying again. The server could have saved the order even if the connection
dropped before we got the receipt.

## Load a receipt by its URL

We've used a dynamic route for a product before. A receipt works much the same way, with one
important difference. Anyone can look up a tent. Knowing an order ID shouldn't let someone see what
another customer bought.

In `routes.ts`, add the order route after `review` inside the customer layout.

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

export function loader({ context, params }: LoaderArgs) {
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

The middleware checks that we have a customer. The loader takes care of ownership by searching only
that customer's orders. Someone else's order ID gets the same 404 as an ID that doesn't exist.

## Find an order again

In `routes/account.tsx`, import `ordersFor` from `../orders.server` and replace the loader. We only
need enough information to build a list of links. There's no reason to send a whole collection of
shipping addresses to the browser.

```tsx title="routes/account.tsx" checkpoint="completing-an-order"
export function loader({ context }: LoaderArgs) {
  const customer = context.get(signedIn)
  const orders = ordersFor(customer.id).map(({ id, subtotal }) => ({ id, subtotal }))
  return { name: customer.name, orders }
}
```

Replace the `Account` component below the sign-out action. We've kept the empty message for new
customers and shortened each order number for display. Follow the `params` prop to see which ID goes
in the URL.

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

## Try placing the same order twice

Run `pnpm dev`, put a tent in your cart and go through checkout with a fictional address. When you
reach `/review`, open the same URL in a second tab. Leave that tab alone for a moment.

In the first tab, click **Pay with WayPal**. Check the order number and the cart count, then
refresh. Did you just buy another tent?

Open **All orders**. There should be one entry. When you submitted the form, the browser sent a POST
to the review page. The action saved the order and redirected you to `/orders/` followed by the new
ID. By the time you clicked Refresh, the browser was asking for that receipt with a GET. You could
refresh it all afternoon without ever calling `place` again.

Now click **Pay with WayPal** in the second tab. This time you really _are_ submitting the form
again. The server should send you to your account, where you'll still find just one order. That's
the check for an empty cart doing its job.

Finally, open the order from the account page and copy its URL. Sign in separately in a private
window and paste the URL there. Even though both accounts say “Robin”, you should see **Order not
found**.

Compare with `node checkpoints/create.ts completing-an-order check-twelve` at the project root.
You've now taken a shopper all the way from browsing to a saved order.

We've given Robin a history of past orders. A short history of products would also come in handy
while browsing. We'll add one in [13. Adding Redux](./adding-redux.md).
