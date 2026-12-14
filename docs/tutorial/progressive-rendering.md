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

In `routes/product.tsx`, import `loadReviews` from `../reviews.server` and add `type SelectArgs`
to the Waypoint import. Replace the loader and add `select` just below it.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
export async function loader({ params }: LoaderArgs<Module>) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return { product, feedback: loadReviews(product.id) }
}

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  return { product: loaderData.product }
}
```

We still await the product because we need to choose between a product page and a 404.
Once we have an ID, we start loading reviews and return the promise as a field. Waypoint can
stream its result later.

There's a subtlety here. By default Waypoint resolves the top-level promise fields for `data`
before rendering the component. Just leaving out `await` would still make the view wait for
reviews. The synchronous `select` function chooses only `product` for `data`. The original
record, including its pending promise, remains available as `loaderData`. We don't need the
first argument of `select` here.

## Put the wait inside the page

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

Add `loaderData` alongside `data` and `actions` in `ProductPage`. After the closing `</article>`,
inside `main`, insert the reviews section.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
<h2>Customer reviews</h2>
<Suspense fallback={<p role="status">Loading reviews…</p>}>
  {loaderData.feedback && <Reviews feedback={loaderData.feedback} />}
</Suspense>
```

`use` reads the promise. While it's pending, React shows the nearest Suspense fallback.
A route's `Pending` export would cover the whole view while its selection waits. Here only
the reviews should be pending. Suspense handles waiting, not a rejection. That's why we caught
the review error separately.

Run `pnpm dev` and open `/products/switchback-22`. Look for the price before Mina's review.
Try `/products/eddy-30` for an empty list. To see the failure message, temporarily throw an
error inside the helper's `try` block. Undo that edit after checking the product still appears.

## What changed

Our loader starts both reads, `select` limits the main view's dependencies, and React
waits at the point of use. Compare `reviews.server.ts` and `routes/product.tsx` with
`node checkpoints/create.ts progressive-rendering check-eight`.

Continue to [9. Reusable Components](./reusable-components.md).
