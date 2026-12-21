---
title: '8. Progressive Rendering'
description: >-
  Show the product price and availability first, then stream slower reviews into the page with React
  Suspense.
sidebar:
  order: 8
---

Think about the first things you look for on a product page. If the pack is too expensive or out of
stock, you may never scroll down to the reviews. It would be a shame to make you wait for them
before you could see the price.

Let's give the reviews a little extra time to load. We'll see what Waypoint waits for before
rendering a route and how to let React handle the wait for just one part of the page.

Continue from `handling-errors` or run `node checkpoints/create.ts handling-errors streaming` at the
project root and open `.work/streaming`. Make sure you've removed the temporary error from the
product loader.

## Give reviews their own loading time

In `catalog.server.ts` you'll find `listReviews`. Our data is local, so the call usually finishes
much too quickly for us to see a loading state. Create `reviews.server.ts` next to that file.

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

We've added a 900-millisecond delay for this exercise. We'll remove it in Chapter 14. We're also
making a distinction that matters to shoppers. “Nobody has reviewed this product” and “We couldn't
retrieve the reviews” shouldn't look the same. We can log the error on the server and tell the page
which message to show.

## Decide what needs to wait

In `routes/product.tsx`, import `loadReviews` from `../reviews.server` and replace the loader. Keep
the existing `actions` and `ErrorBoundary` exports.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
export async function loader({ params }: Route.LoaderArgs) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return {
    product,
    deferred: { feedback: loadReviews(product.id) },
  }
}
```

We still `await` the product. Until that lookup finishes, we don't know whether we should render the
page or return a 404. Once we have the product, we start the review lookup and return its promise.

You might be wondering why we put `feedback` inside another object. Couldn't we just return
`{ product, feedback: loadReviews(product.id) }`?

Think back to the catalog page. We wrote `await listProducts()` in the loader so we could use
`data.products.map` in the view. We could also have returned `{ products: listProducts() }` there.
Waypoint resolves promise fields at the top level of the loader's record before rendering the view.
That's handy for the catalog, but putting `feedback` at the top level would make us wait for the
reviews even if we left off `await`.

The resolution is **shallow**. In our loader, the top-level field `deferred` is an object that's
already available. The promise inside it reaches React as `data.deferred.feedback`. We chose the
name `deferred` to make that choice easy to spot. We could call it `details` and get exactly the
same behavior.

## Render reviews with Suspense

Import `Suspense` and `use` from `react`. Insert this component between the loader and `actions`.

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

The prop type comes from the return type of `loadReviews`, which is a promise. Calling
`use(feedback)` gives us the result if it's ready. If it isn't, React suspends the component and
looks for the nearest `Suspense` boundary.

Where we put that boundary is important. We want the price and **Add to cart** to stay on screen. In
`ProductPage`, add the following after `</article>`, still inside `main`.

```tsx title="routes/product.tsx" checkpoint="progressive-rendering"
<h2>Customer reviews</h2>
<Suspense fallback={<p role="status">Loading reviews…</p>}>
  {data.deferred && <Reviews feedback={data.deferred.feedback} />}
</Suspense>
```

Our missing-product response doesn't include `deferred`, so we check for it before passing the
promise along. As the server streams the result to the browser, React can replace “Loading reviews…”
with the reviews. The surrounding product page is already there.

### Watch the two parts arrive

Run `pnpm dev` and open `/products/switchback-22`. Watch the area below the pack. You should see the
price while the loading message is still visible, then reviews from Mina and Cal.

What if the parent needed the reviews too? In `ProductPage`, temporarily add
`if (data.deferred) use(data.deferred.feedback)` just after the missing-product check. Reload. Now
the parent is waiting before it even renders the boundary. Remove the extra line and refresh again.

Try `/products/eddy-30` for a product with no reviews. Then temporarily throw an error inside the
`try` block in `loadReviews`. The pack should still be available to buy. Suspense handles the wait,
and the helper handles the failed lookup. Undo the edit.

We chose which data the route needed immediately and where React could wait for the rest. Compare
your two files with `node checkpoints/create.ts progressive-rendering check-eight`.

In [9. Reusable Components](./reusable-components.md) we'll put some more gear on this page. We
already have a way to display a product in the catalog. Let's reuse it.
