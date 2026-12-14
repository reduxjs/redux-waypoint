---
title: '6. Updating Data'
sidebar:
  order: 6
---

When a shopper adds a pack we need to save the choice and show the new count, even
though the button and the count live in different routes.

## What you'll learn

- Call a typed server action from a route component.
- Validate a change and let Waypoint refresh the detail page and its parent together.

Continue from `working-with-urls`, or run `node checkpoints/create.ts working-with-urls basket`
and edit `.work/basket`. Stop Vite while adding files.

## Give each shopper a cart

The starter's `session.server.ts` uses a random cookie to find a separate cart for each
visitor. Each cart is a map of product IDs to quantities. The functions in `cart.server.ts`
count the items and calculate prices. Restarting the server clears the carts.

Let's make the cart available to every route. In `middleware.server.ts`, import `openSession`
from `./session.server`. Put it first in the middleware array, keeping the document language
setting below it.

```ts title="middleware.server.ts" checkpoint="updating-data"
export const middleware: RequestMiddleware[] = [
  openSession,
  ({ context }) => {
    context.set(documentAttributes, { html: { lang: 'en' } })
  },
]
```

Now `context.get(shopper)` finds the session for the current request. We'll look inside
`openSession` in Chapter 10.

## Count items in the layout

In `routes/layout.tsx`, add `type LoaderArgs` to the Waypoint import. Import `countItems` from
`../cart.server` and `shopper` from `../session.server`. After `type Module`, add this loader.

```tsx title="routes/layout.tsx" checkpoint="updating-data"
export function loader({ context }: LoaderArgs<Module>) {
  const session = context.get(shopper)
  return { count: countItems(session.cart) }
}
```

Destructure `data` alongside `children` and add this link after Catalog.

```tsx title="routes/layout.tsx" checkpoint="updating-data"
<Link to="/cart">Cart ({data.count})</Link>
```

## Add a product

In `routes/product.tsx`, add `action` to the Waypoint import, import `useState` from `react`
and `shopper` from `../session.server`. Add this export between the loader and price formatter.

```tsx title="routes/product.tsx" checkpoint="updating-data"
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
```

An **action** is a server operation the page can call. The `actions` export defines the operations.
Waypoint gives the view a matching `actions` prop with a function for each one. Calling
`actions.add(1)` sends the quantity to the handler. Waypoint supplies the second argument,
including the matched URL parameters and this request's context.

TypeScript infers the call's input from `quantity: number`. Try `actions.add('1')` in
the component below and see what your editor says, then restore the number.
Anyone can send a request, so the handler still
checks for a positive integer. It looks up the URL's product again and includes what's already in
the cart when checking stock. Only the server changes the map.

Add `actions` to the props you destructure in `ProductPage`. Begin the component like this,
keeping the product lookup and missing-product branch below it.

```tsx title="routes/product.tsx" checkpoint="updating-data"
const [message, setMessage] = useState('')

async function addOne() {
  const result = await actions.add(1)
  setMessage(result.status === 'success' ? 'Added to cart.' : 'Could not add this item.')
}
```

After the availability paragraph inside the article, add the button and status message.

```tsx title="routes/product.tsx" checkpoint="updating-data"
<button disabled={!product.inventory} onClick={addOne}>
  Add to cart
</button>
<p role="status">{message}</p>
```

## Edit the cart

In `routes.ts`, add the cart after the product detail route.

```ts title="routes.ts" checkpoint="updating-data"
route('cart', './routes/cart.tsx'),
```

Create `routes/cart.tsx`. Begin with the imports and a loader for the current shopper's cart.

```tsx title="routes/cart.tsx" checkpoint="updating-data"
import { action, Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'
import { useState } from 'react'

import { readCart } from '../cart.server'
import { findProduct } from '../catalog.server'
import { shopper } from '../session.server'

type Module = typeof import('./cart')

export function loader({ context }: LoaderArgs<Module>) {
  return readCart(context.get(shopper).cart)
}
```

Next, add an `update` action. The cart URL names no product, so the caller supplies an ID
along with the quantity. Check that the item belongs to this cart before changing it.

```tsx title="routes/cart.tsx" checkpoint="updating-data"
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
          { issues: [{ message: 'Check the item and available stock.' }] },
          { status: 'unprocessable_content' },
        )
      }

      if (input.quantity === 0) cart.delete(product.id)
      else cart.set(product.id, input.quantity)
    },
  }),
}
```

Zero removes the line. Every other accepted quantity is a whole number within inventory.
The caller never sets a price. Each time the loader runs, `readCart` looks up current prices
and returns the items with their line totals and the subtotal.

## Show the cart and change a quantity

Finish the file with the formatter and view. If there are two packs, clicking **+** calls
`actions.update({ id, quantity: 3 })` through the local `update` function. The product page
adds to the previous quantity. The cart replaces it.

```tsx title="routes/cart.tsx" checkpoint="updating-data"
const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Cart({ data, actions }: RouteProps<Module>) {
  const [message, setMessage] = useState('')

  async function update(id: string, quantity: number) {
    const result = await actions.update({ id, quantity })
    setMessage(result.status === 'success' ? '' : 'Could not change quantity.')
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
          <strong>{price.format(lineCents / 100)}</strong>
        </section>
      ))}
      <p role="status">{message}</p>
      <p className="price">Subtotal {price.format(data.subtotal / 100)}</p>
      <Link to="/products">Continue shopping</Link>
    </main>
  )
}
```

## Watch the header

Run `pnpm dev`. Add a Switchback daypack, open Cart, and click **+**. The count should reach two
and the subtotal should be $158.00. Remove the pack. Try the same URL in a private window.

After a successful call, Waypoint runs the current page's loaders again. The shared layout and
the cart receive fresh data together. Our only local state is a message about the last operation.

You now have two ways to change one shopper's cart. Compare your routes with
[updating-data](../../examples/storefront/checkpoints/updating-data/) or create a clean
comparison with `node checkpoints/create.ts updating-data check-six`.

Continue to [7. Handling Errors](./handling-errors.md).
