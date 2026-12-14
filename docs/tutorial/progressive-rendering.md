---
title: '8. Progressive Rendering'
sidebar:
  order: 8
---

A shopper can check a pack's size and price while reviews are on the way. Let's keep a slow
review lookup from holding up the entire product page.

## What you'll learn

- Decide which values the page needs before it can render.
- Wait for the rest inside a React Suspense boundary and handle a failed lookup locally.

Continue from `handling-errors`, or run `node checkpoints/create.ts handling-errors streaming`
at the project root and edit `.work/streaming`.

## Give reviews their own loading time

Create `reviews.server.ts` next to `catalog.server.ts`. Our sample data is local, so we'll
pause for 900 milliseconds to stand in for a slower service. Delete the wait and its import
to turn the delay off.

```ts title="reviews.server.ts" checkpoint="progressive-rendering"
import { setTimeout as wait } from 'node:timers/promises'

import { listReviews } from './catalog.server'

export async function loadReviews(id: string) {
  await wait(900)
  try {
    return { reviews: await listReviews(id), failed: false }
  } catch (error) {
    console.error(error)
    return { reviews: [], failed: true }
  }
}
```

An empty result and a failed lookup deserve different messages. We log the error on the
server and send only a flag. This way even a failed lookup can leave the product usable.

## Decide what needs to wait

In `routes/product.tsx`, import `loadReviews` from `../reviews.server`. Replace the loader.
We need the product to decide whether to render a page or return a 404. Once we have its ID,
we can start loading reviews without waiting for them.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
export async function loader({ params }: LoaderArgs<Module>) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return {
    product,
    deferred: { feedback: loadReviews(product.id) },
  }
}
```

Why put `feedback` inside another object? Waypoint resolves promises in the **top-level fields**
of the loader's record before rendering the view. If we returned `{ product, feedback: loadReviews(product.id) }`,
the whole page would wait for reviews even without an `await`.

That resolution is shallow. Here the top-level field `deferred` is an object that's ready
immediately. The promise inside it reaches React as `data.deferred.feedback`. We chose the
name `deferred` to tell readers which results will arrive later. Any property name would work.

## Render reviews with Suspense

Add `Suspense` and `use` to the React import. Insert this ordinary React component before
`actions`. Its prop has the return type of our asynchronous helper.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
function Reviews({ feedback }: { feedback: ReturnType<typeof loadReviews> }) {
  const { reviews, failed } = use(feedback)
  if (failed) return <p role="alert">Reviews are unavailable. Reload to try again.</p>
  if (!reviews.length) return <p>No reviews yet.</p>

  return (
    <div className="reviews">
      {reviews.map((review) => (
        <blockquote key={review.author}>
          <p>{review.text}</p>
          <footer>
            {review.author} · {review.rating} out of 5
          </footer>
        </blockquote>
      ))}
    </div>
  )
}
```

Keep the existing props and missing-product branch in `ProductPage`. Inside `main`, after
the closing `</article>`, insert the reviews section. The 404 response has no `deferred`
field, so check that it's present before passing the promise to `Reviews`.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
<h2>Customer reviews</h2>
<Suspense fallback={<p role="status">Loading reviews…</p>}>
  {data.deferred && <Reviews feedback={data.deferred.feedback} />}
</Suspense>
```

`use` reads the promise. While it's pending, React shows the nearest Suspense fallback.
The shopper can see the price and add the pack to the cart while Waypoint streams the
reviews. Suspense handles the wait. Our server helper handles a failed lookup.

Run `pnpm dev` and open `/products/switchback-22`. Look for the price before Mina's review.
Try `/products/eddy-30` for an empty list. To see the failure message, temporarily throw an
error inside the helper's `try` block. Undo that edit after checking the product still appears.

## What changed

We awaited the product and left a nested promise for React. By placing Suspense around
just the reviews, we let the rest of the page render immediately.

Compare `reviews.server.ts` and `routes/product.tsx` with
`node checkpoints/create.ts progressive-rendering check-eight`.

Continue to [9. Reusable Components](./reusable-components.md).
