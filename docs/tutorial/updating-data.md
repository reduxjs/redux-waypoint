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

Use the supplied files in `checkpoints/updating-data` at the project root. Copy `session.server.ts`,
`cart.server.ts` and `middleware.server.ts` into your copy, replacing the existing middleware.
The server gives each new visitor a random cookie and keeps a separate map of product IDs to
quantities. We'll open up that code in Chapter 10. For now, `context.get(shopper)` finds the
current session. Restarting the server clears the maps.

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

Copy the supplied `routes/cart.tsx` from the same chapter directory into `routes/`. In `routes.ts`,
append this child of the layout.

```ts title="routes.ts" checkpoint="updating-data"
route('cart', './routes/cart.tsx'),
```

Open the new route file. Its loader calls `readCart` to get the items and subtotal. Find the
`update` action. Here we send an absolute quantity and an ID because the cart URL names no product.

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

Find the buttons at the end of the file. If there are two packs, clicking **+** calls
`actions.update({ id, quantity: 3 })` through the local `update` function. The product page
adds to the previous quantity. The cart replaces it.

A zero removes the line. Every other accepted quantity is a whole number within inventory.
Notice what's missing from the input. Prices come from the catalog and the server computes every line total.

## Watch the header

Run `pnpm dev`. Add a Switchback daypack, open Cart, and click **+**. The count should reach two
and the subtotal should be $158.00. Remove the pack. Try the same URL in a private window.

After a successful call, Waypoint runs the current page's loaders again. The shared layout and
the cart receive fresh data together. Our only local state is a message about the last operation.

You now have two ways to change one shopper's cart. Compare your routes with
[updating-data](../../examples/storefront/checkpoints/updating-data/) or create a clean
comparison with `node checkpoints/create.ts updating-data check-six`.

Continue to [7. Handling Errors](./handling-errors.md).
