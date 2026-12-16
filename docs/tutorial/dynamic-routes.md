---
title: '4. Dynamic Routes'
description: >-
  Give each product its own URL. Match a dynamic route, read its parameter, and load the right
  product for the detail page.
sidebar:
  order: 4
---

Find the Alder Two-Person Tent in the catalog. We can see the price and whether it's in stock, but
there's a description in the product record that we haven't shown anywhere yet. Let's give the tent
a page where we can read it.

We could add a route for `/products/alder-2`. What would we do for the other 14 products? Since the
page should work the same way for each of them, we'll write one route that matches all 15 URLs and
use part of the path to decide which record to load.

Start with `loading-data`. For a fresh copy, run `node checkpoints/create.ts loading-data details`
at the project root and open `.work/details`. This time we'll add a route before we create its page.
Stop Vite with Ctrl+C so it won't try to load the missing file.

## Add a route parameter for the product ID

In `routes.ts`, add this entry after the catalog route, inside the same layout.

```ts title="routes.ts" checkpoint="dynamic-routes"
route('products/:productId', './routes/product.tsx'),
```

The colon marks a **route parameter**. Waypoint matches one segment of the path and puts its value
in `params` under the name we chose. Here's what our loader will see.

| Address             | `params.productId` |
| ------------------- | ------------------ |
| `/products/alder-2` | `'alder-2'`        |
| `/products/firefly` | `'firefly'`        |
| `/products/42`      | `'42'`             |

Even the last value is a string. Our catalog uses string IDs, so we can pass the value straight to
`findProduct` once we've checked that it's there.

## Look up the product

Matching a URL doesn't tell us whether the item exists. Someone could type any of those three
addresses, and our catalog only has records for the first two. What should the person who opens the
third one see?

Create `routes/product.tsx`. Notice the singular filename. `products.tsx` still handles the list.

```tsx title="routes/product.tsx" checkpoint="dynamic-routes"
import { Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'

type Module = typeof import('./product')

export async function loader({ params }: LoaderArgs) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return { product }
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductPage({ data }: RouteProps<Module>) {
  const { product } = data
  if (!product) {
    return (
      <main className="page">
        <title>Product not found</title>
        <h1>Product not found</h1>
        <Link to="/products">Back to catalog</Link>
      </main>
    )
  }

  return (
    <main className="page">
      <title>{product.name}</title>
      <Link to="/products">Back to catalog</Link>
      <article className="detail">
        <img src={product.image} alt="" width="240" height="200" />
        <div>
          <p>{product.category}</p>
          <h1>{product.name}</h1>
          <p className="price">{price.format(product.priceCents / 100)}</p>
          <p>{product.description}</p>
          <p>{product.inventory > 0 ? 'In stock' : 'Out of stock'}</p>
        </div>
      </article>
    </main>
  )
}
```

`LoaderArgs` describes the information Waypoint gives the loader. `RouteProps<Module>` describes
what the view receives after the loader runs.

For a missing product, we'd like to keep the header and give the shopper a way back to the catalog.
`response` lets us return a record for the page to render and set the HTTP status of the document.
Here `'not_found'` gives us a 404. TypeScript includes `null` in the type of `data.product`, which
is why we handle that case before reading the name or price.

Start Vite with `pnpm dev` and open `/products/alder-2`. Try the other two addresses in the table.
On the last one, refresh with the Network panel open. You should see both a 404 document response
and our own product-not-found page.

## Link to the product

Let's make those URLs easier to visit. In `routes/products.tsx`, change the type-only import to
`import { Link, type RouteProps } from '@reduxjs/waypoint'`. Replace the `h2` inside the list with
this one.

```tsx title="routes/products.tsx" checkpoint="dynamic-routes"
<h2>
  <Link to="/products/:productId" params={{ productId: product.id }}>
    {product.name}
  </Link>
</h2>
```

Look at the link for the first pack in your browser's Elements panel. Its `href` ends in
`/products/switchback-22`. We supplied a template and an ID, and `Link` filled in the segment and
encoded the value.

Try changing the key in `params` from `productId` to `id`. TypeScript can tell from the template
that `productId` is required. Change it back. If you also want TypeScript to check templates against
your route list, you can
[register the routes](../guides/type-inference.md#check-links-against-your-routes).

Open two products in separate tabs, then follow **Back to catalog**. If your links or the
missing-product page behave differently, run `node checkpoints/create.ts dynamic-routes check-four`
from the project root and compare `routes.ts` and the two product modules.

Now we can link to one tent or to everything in the store. In
[5. Working with URLs](./working-with-urls.md) we'll make it possible to link to just the tents,
with the least expensive one first.
