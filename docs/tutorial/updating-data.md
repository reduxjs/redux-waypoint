---
title: '6. Updating Data'
description: >-
  Add products to a cart with a server action and keep the item count in the store header in sync
  with the product page.
sidebar:
  order: 6
---

Suppose you've found the tent you want and you click **Add to cart**. What do you expect to happen?
For one thing, you'd like to know that the click worked. You'd probably also glance at the cart
count in the header.

Those two pieces of UI live in different route modules. The button belongs to the product page and
the header belongs to its parent layout. Let's see how we can update both when the shopper changes
the cart.

We'll use a route **action** to make a change on the server, `useAction` to show what a button is
doing, and a loader on the layout to keep the count up to date.

Continue from `working-with-urls`, or run `node checkpoints/create.ts working-with-urls basket` and
open `.work/basket`. Stop Vite while we add the cart route.

## Give each shopper a cart

So far every visitor has looked at the same products. If we put a single cart next to the product
array in `catalog.server.ts`, every visitor would also be adding things to the same cart. That would
make for a very surprising checkout!

The starter includes `session.server.ts`. It uses Waypoint's `createCookie` to read a random ID from
the browser and look up that visitor's session on the server. Each session has a cart, a map from
product ID to quantity. We'll look more closely at the cookie when we add sign-in in Chapter 10.

We need that cart on every page. In `middleware.server.ts`, import `openSession` from
`./session.server` and add it at the beginning of the existing array.

```ts title="middleware.server.ts" checkpoint="updating-data"
export const middleware: RequestMiddleware[] = [
  openSession,
  ({ context }) => {
    context.set(documentAttributes, { html: { lang: 'en' } })
  },
]
```

**Middleware** runs as part of handling a request. Here `openSession` makes the session available to
the loaders and actions for that request. Anywhere we have the request's `context`, we can use
`context.get(shopper)` to read the same session.

## Count items in the layout

The header needs a number, even on a page like the homepage that doesn't load any data of its own. A
layout can export a loader just like any other route.

Open `routes/layout.tsx`. Add `type LoaderArgs` to the Waypoint import. Import `countItems` from
`../cart.server` and `shopper` from `../session.server`. Add this loader after `type Module`.

```tsx title="routes/layout.tsx" checkpoint="updating-data"
export function loader({ context }: LoaderArgs) {
  const session = context.get(shopper)
  return { count: countItems(session.cart) }
}
```

Why `countItems` instead of `cart.size`? One tent and two packs make three items, even though the
map only has two keys. The helper adds up the quantities.

Destructure `data` alongside `children` in `Layout`. After the Catalog link, add the cart count.

```tsx title="routes/layout.tsx" checkpoint="updating-data"
<Link to="/cart">Cart ({data.count})</Link>
```

## Add a product

We've used loaders to read records on the server. To change one, we can export a collection of
actions from the route. Let's start with one operation, `add`.

In `routes/product.tsx`, add `action` and `useAction` to the Waypoint import and import `shopper`
from `../session.server`. Insert this export between the loader and price formatter.

<!-- oxfmt-ignore -->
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

Imagine we click the button on `/products/alder-2`. Which information do we actually need to send?
The URL already tells us the ID. The session tells us whose cart to use, and the server can look up
the current inventory. All we need from the button is how many to add.

The handler's first argument describes that input. Waypoint supplies the second argument, including
the URL parameters and request context. Even though TypeScript knows `quantity` should be a number,
someone can send a request without using our button. That's why the handler checks the quantity and
the available stock before changing anything. If a check fails, we return a list of issues with HTTP
status 422 (`unprocessable_content`). We'll put those messages to work in the next chapter.

### Connect the button

There's a useful distinction between the `actions` we export and the `actions` we receive as a prop.
The export describes the work to run on the server. The prop gives us functions we can call from the
browser to ask the server to do that work.

Destructure `actions` alongside `data` in `ProductPage`. Add this line at the top of the component,
before the early return for a missing product.

```tsx title="routes/product.tsx" checkpoint="updating-data"
const { submit, pending, result } = useAction(actions.add)
```

You can call `await actions.add(1)` directly if your own code handles the answer and any rejection.
For a button, we also want to know when to disable it and what to display when the request finishes.
That's what `useAction` gives us.

Below the availability paragraph inside the article, add the following.

```tsx title="routes/product.tsx" checkpoint="updating-data"
<button disabled={pending || !product.inventory} onClick={() => submit(1)}>
  {pending ? 'Adding…' : 'Add to cart'}
</button>
<p role="status" hidden={pending}>
  {result && (result.status === 'success' ? 'Added to cart.' : 'Could not add this item.')}
</p>
```

`submit` takes the same arguments as `actions.add`. Try passing `'1'` instead of `1` and look at the
error in your editor. TypeScript got that information from the handler we wrote on the server.

Restore `submit(1)`. While the call is in progress, `pending` is true and a second submission on
this hook won't start another request. `result` starts out as `null`. The hook keeps its last answer
during the next submission, so we hide the old message while the button says “Adding…”.

## Edit the cart

Now let's give the shopper a place to see what they've added. In `routes.ts`, add this child after
the product detail route.

```ts title="routes.ts" checkpoint="updating-data"
route('cart', './routes/cart.tsx'),
```

Create `routes/cart.tsx`. Start with the imports, a type for the page's props, and the loader.

<!-- oxfmt-ignore -->
```tsx title="routes/cart.tsx" checkpoint="updating-data"
import { action, Link, type LoaderArgs, response, type RouteProps, useAction } from '@reduxjs/waypoint'

import { readCart } from '../cart.server'
import { findProduct } from '../catalog.server'
import { shopper } from '../session.server'

type CartProps = RouteProps<typeof import('./cart')>

export function loader({ context }: LoaderArgs) {
  return readCart(context.get(shopper).cart)
}
```

`readCart` combines the quantities in the session with the current products and prices from the
catalog. It returns `items` and a `subtotal` in cents. Take a look at `cart.server.ts` if you're
curious about how we calculate them.

This page has a slightly different job from the product page. If you have two packs and click **+**,
we'll ask the server to set the quantity to three. If you click **Remove**, we'll set it to zero.
Since `/cart` doesn't identify a particular product, we need to send the ID this time.

Append the `update` action to `routes/cart.tsx`.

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

The server checks that the product is already in this cart. Notice that neither action accepts a
price or a total. A shopper can ask for a different quantity, but the server always calculates how
much it costs.

## Give each row its own controls

If we put a single `useAction` in the cart page, updating the tent would also make the pack look
busy. If we put one hook on every button, a shopper could increase the quantity and remove the same
item before either request finished.

Let's put the hook in `CartRow`. All three buttons in a row will share one pending state, and the
other rows can still work independently.

Add the formatter, the row's props and `CartRow` below the action.

<!-- oxfmt-ignore -->
```tsx title="routes/cart.tsx" checkpoint="updating-data"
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
      <strong>{price.format(lineCents / 100)}</strong>
      <span role="status" hidden={pending}>
        {result && result.status !== 'success' && 'Could not change quantity.'}
      </span>
    </section>
  )
}
```

`CartProps` lets us get the type of one item from the loader's array and the type of `update` from
the route's actions. That way the row stays in sync with both exports.

Finish the file with the page component. Give each row the product ID as its key so its submission
state stays with that product when another row disappears.

```tsx title="routes/cart.tsx" checkpoint="updating-data"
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
      <Link to="/products">Continue shopping</Link>
    </main>
  )
}
```

## Watch the header

Run `pnpm typecheck` and `pnpm dev`. Open the Switchback 22L Daypack and add one to the cart. Open
**Cart (1)**. Now, before clicking **+**, keep an eye on the number in the header.

The quantity in the row changes to two, the subtotal changes to $158.00, and the header says **Cart
(2)**. How did a button in `CartRow` manage to update `Layout`? We never passed it a callback for
changing the count.

Go back to the end of the `update` handler. It doesn't even return a new count! It changes the cart
on the server. After a successful action, Waypoint asks the server for fresh data for the current
page. This is called **revalidation**. Both the layout loader and the cart loader run again, each
reading the updated cart. React gets the new props for both views.

The wait for that refresh is included in `pending`. If you slow the network in developer tools, you
can see the row stay disabled until the new quantity arrives. Try adding a second product and
changing just one row. Then remove both items.

> Our demo keeps carts in the server process. Refreshing the browser keeps your cart. Restarting the
> server clears it. A private window gets a separate cart.

You can compare these changes with `node checkpoints/create.ts updating-data check-six`. We've seen
what a successful action does. In [7. Handling Errors](./handling-errors.md) we'll try adding more
gear than the store has in stock.
