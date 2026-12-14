---
title: '7. Handling Errors'
sidebar:
  order: 7
---

The Eddy Trail Flask has one unit left. Two clicks can ask for two flasks. Let's tell the
shopper what they can do about it, without treating a stock limit as a broken page.

## What you'll learn

- Choose between a rendered response, a validation issue, and a route error boundary.
- Offer a safe way to recover when the server doesn't answer.

Use your cart from Chapter 6 or start with `node checkpoints/create.ts updating-data recovery`
and open `.work/recovery`. Run `pnpm dev`.

## Decide what went wrong

Open `/products/missing`. The loader ran successfully and found no product. We already return
`response({ product: null }, { status: 'not_found' })` so a direct visit gets HTTP 404 and
the visitor sees a way back. Now open `/products/ridgeline-1`. An unavailable tent still has a
valid page. We show **Out of stock** and disable Add to cart.

An action can also receive a bad request from a modified client. In `routes/product.tsx` and
`routes/cart.tsx`, keep the handler checks. Return issues for invalid quantities using
`'unprocessable_content'` (422). In the cart, replace the validation return with this one.

```tsx title="routes/cart.tsx" checkpoint="handling-errors"
return response(
  { issues: [{ message: 'Use a whole number within available stock. Try decreasing the quantity.' }] },
  { status: 'unprocessable_content' },
)
```

In `routes/product.tsx`, replace the combined quantity and stock check after `const current`
with two guards. Someone who already has the last flask needs a different explanation
from someone who submitted half a flask.

```tsx title="routes/product.tsx" checkpoint="handling-errors"
if (!Number.isInteger(quantity) || quantity < 1) {
  const issues = [{ message: 'Choose a positive whole number.' }]
  return response({ issues }, { status: 'unprocessable_content' })
}
if (current + quantity > product.inventory) {
  return response(
    { issues: [{ message: 'Only ' + product.inventory + ' available. Already in your cart: ' + current }] },
    { status: 'unprocessable_content' },
  )
}
```

## Read the answer

Replace `addOne` in `routes/product.tsx`. Keep the existing status paragraph.

```tsx title="routes/product.tsx" checkpoint="handling-errors"
async function addOne() {
  try {
    const result = await actions.add(1)
    if (result.status === 'invalid') {
      setMessage(result.issues[0]?.message ?? 'Check the quantity.')
    } else if (result.status === 'failed') {
      setMessage('The change failed. Refresh your cart before trying again.')
    } else if (result.status === 'success') {
      setMessage('Added to cart.')
    }
  } catch {
    setMessage('No answer arrived. Check your cart before trying again.')
  }
}
```

A validation result gives us a public explanation we chose to send. A server error can give us a
`failed` result. A lost connection is trickier. The write might have succeeded. Check the cart
before sending it again.

In `routes/cart.tsx`, use the same try/catch in `update`. Keep its parameters and call
`await actions.update({ id, quantity })` in place of `await actions.add(1)`. Set the success
message to `Cart updated.`

Show `{product.inventory} available` in a span before the line price. Use the
[cart file](../../examples/storefront/checkpoints/handling-errors/routes/cart.tsx) and
[product file](../../examples/storefront/checkpoints/handling-errors/routes/product.tsx)
for the exact messages. Try adding the flask twice, then remove it and add it again.

## Recover from an unexpected failure

If the product lookup itself throws, the route can't render its usual view. Add
`type ErrorBoundaryProps` to the Waypoint import in `routes/product.tsx`. Add this export before
the price formatter.

```tsx title="routes/product.tsx" checkpoint="handling-errors"
export function ErrorBoundary({ retry }: ErrorBoundaryProps<Module>) {
  return (
    <main className="page" role="alert">
      <h1>We couldn't load this product.</h1>
      <div className="actions">
        {retry && <button onClick={retry}>Try again</button>}
        <Link to="/products">Browse other gear</Link>
      </div>
    </main>
  )
}
```

A thrown error takes us to this boundary instead of the usual product view. The layout still renders
the navigation. A boundary on the layout itself can replace the
whole store when the layout fails. We supply our own message because server errors can
include private details. Waypoint offers `retry` when it can identify a server loader to rerun.

Temporarily put `if (params.productId === 'firefly') throw new Error('Demo failure')` at the
start of the product loader. Open `/products/firefly`. Compare the page with the server log.
Try the retry button if shown. The failure is deterministic, so remove the line and reload
to recover.

You now have separate recovery paths for expected outcomes, invalid changes and unexpected
page failures. Compare both routes with `node checkpoints/create.ts handling-errors check-seven`.

Continue to [8. Progressive Rendering](./progressive-rendering.md).
