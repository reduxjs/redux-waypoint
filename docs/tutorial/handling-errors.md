---
title: '7. Handling Errors'
description: >-
  Handle a rejected cart quantity and recover from unexpected server errors while keeping the rest
  of the storefront usable.
sidebar:
  order: 7
---

Use your Chapter 6 app with `pnpm dev` running. For a fresh copy, run
`node checkpoints/create.ts updating-data recovery` and start Vite in `.work/recovery`.

Open `/products/eddy-flask`. There's one Eddy Trail Flask left. Add it to your cart, wait for the
count to change, and try adding another.

The second click didn't change the cart. That's the right outcome, but “Could not add this item”
doesn't tell us much. Is the store out of stock? Should we click again?

We'll give shoppers a better answer by distinguishing a validation issue from a request that failed
or never answered. We'll also give a product page that couldn't load a way to recover without losing
the store navigation.

## Decide what went wrong

Before we change any code, compare these two URLs.

- At `/products/missing`, the lookup finished and found no record. We returned
  `response({ product: null }, { status: 'not_found' })` so the document has a 404 status and our
  page can offer a link back to the catalog.
- At `/products/ridgeline-1`, we have a perfectly good product page. We show the price and **Out of
  stock**, and disable **Add to cart**.

The flask is a third case. It's in stock, but the one available unit is already in our cart. The
page loaded fine. It's the change we're asking for that the server can't accept.

## Explain a rejected quantity

In `routes/product.tsx`, find the combined check after `const current` in `actions.add`. Replace
that check with two guards, leaving `cart.set` below them.

<!-- oxfmt-ignore -->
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

We use `response` again here. In an action, returning `issues` with
`status: 'unprocessable_content'` tells Waypoint that the input was invalid. The HTTP status is 422.
The handler returns before changing the cart, and Waypoint doesn't need to refresh the page.

In `routes/cart.tsx`, keep the checks in `actions.update` and replace the validation `return` inside
the `if` with this one.

<!-- oxfmt-ignore -->
```tsx title="routes/cart.tsx" checkpoint="handling-errors"
return response(
  { issues: [{ message: 'Use a whole number within available stock. Try decreasing the quantity.' }] },
  { status: 'unprocessable_content' },
)
```

## Read the answer

How do we get the server's explanation to the shopper? We're already reading `result` from
`useAction` in `ProductPage`. Replace the status paragraph below **Add to cart** in
`routes/product.tsx`.

```tsx title="routes/product.tsx" checkpoint="handling-errors"
<p role="status" hidden={pending}>
  {result?.status === 'success' && 'Added to cart.'}
  {result?.status === 'invalid' && result.issues[0]?.message}
  {result?.status === 'failed' && 'Could not add this item.'}
  {result?.status === 'unanswered' && 'Check your cart before adding this item again.'}
</p>
```

There are three cases worth keeping separate here.

- `invalid` means our handler told us what the shopper can correct. We can display the message we
  wrote for them.
- `failed` means the server answered with an error status. For example, middleware could refuse a
  request with a 403. The result includes the status code.
- `unanswered` means the call ended without a usable answer. We don't know whether the server made
  the change.

Imagine the connection drops just after `cart.set`. If we automatically send the same request again,
we might add a second pack. Waypoint doesn't retry the action. The safest advice we can give the
shopper is to check the cart before trying again.

In `CartRow` in `routes/cart.tsx`, replace the line price and the status span below it with the
following. The server's explanation now appears next to the controls that prompted it.

```tsx title="routes/cart.tsx" checkpoint="handling-errors"
<span>{product.inventory} available</span>
<strong>{price.format(lineCents / 100)}</strong>
<span role="status" hidden={pending}>
  {result?.status === 'invalid' && result.issues[0]?.message}
  {result?.status === 'failed' && 'Could not update this item.'}
  {result?.status === 'unanswered' && 'Refresh your cart to check the quantity.'}
</span>
```

Try adding the flask twice, starting with an empty cart. You should see how many are available and
how many are already in your cart. Open the cart and click **+**. This time the issue appears in the
row. Remove the flask and go back to its page. You can add one again.

## Recover from an unexpected failure

What if the product lookup itself throws? We don't have a product to render, and we don't even know
whether the ID exists. Showing “Product not found” would be misleading.

Add `type ErrorBoundaryProps` to the Waypoint import in `routes/product.tsx` and insert this export
before the price formatter.

```tsx title="routes/product.tsx" checkpoint="handling-errors"
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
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

Waypoint can render this **error boundary** where the product would have appeared. We put it on the
product route so the layout above it can keep showing the header and cart count. A failure in the
layout's own loader would need a boundary on the layout or an ancestor.

We supply a public message and leave the original error details on the server. When Waypoint can
identify the server loader to run again, it also supplies `retry`. Running a read again is quite
different from repeating a purchase or an addition to the cart.

### Try a broken lookup

Temporarily add `if (params.productId === 'firefly') throw new Error('Demo failure')` at the start
of the product loader. Open `/products/firefly`. Compare the server log with what the shopper sees,
and try the other links in the header. If **Try again** appears, click it. Our code throws every
time, so remove the temporary line and reload to recover.

Compare your two route modules with `node checkpoints/create.ts handling-errors check-seven`. So
far, a problem reading product data has affected the whole product page. Would we want the same
thing to happen if just the reviews were slow? We'll explore that in
[8. Progressive Rendering](./progressive-rendering.md).
