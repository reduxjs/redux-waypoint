---
title: '4. Dynamic Routes'
sidebar:
  order: 4
---

The catalog shows what a tent costs. Before buying one, I'd like to read its description and send
a friend a link. Let's give every product a permanent address using a single new page.

## What you'll learn

- Match a changing part of a path and read it in a loader.
- Build a link with a parameter and render a useful 404 page.

Continue from `loading-data`. To start fresh, run `node checkpoints/create.ts loading-data details`
from `waypoint-outfitters` and open `.work/details`. Stop Vite while changing the route list.
All file paths in the steps below start at your working copy.

## Add a route parameter for the product ID

Keep the existing children of the layout in `routes.ts`. Add this entry after the catalog route.

```ts title="routes.ts" checkpoint="dynamic-routes"
route('products/:productId', './routes/product.tsx'),
```

The colon marks a **route parameter**. The name that follows becomes a key in `params`. At
`/products/alder-2`, Waypoint gives the loader
`params.productId` with the value `'alder-2'`. Even a segment like `42` arrives as a string.
Our catalog already uses string IDs.

## Look up the product

Create `routes/product.tsx`. The starter supplies `findProduct`. It can return `undefined`,
so decide what someone following an old link should see before reading any product fields.

```tsx title="routes/product.tsx" checkpoint="dynamic-routes"
import { Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'

type Module = typeof import('./product')

export async function loader({ params }: LoaderArgs<Module>) {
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

`LoaderArgs` describes what Waypoint passes to the loader. `RouteProps` works in the other
direction. It follows both return paths into the component, so TypeScript asks us to handle
`null`. The `response` helper lets us render that case inside the store while sending an HTTP
404 on a direct visit. The component still reads `data.product`.

Run `pnpm dev`. Open `/products/alder-2` directly. Then change just the last segment to
`firefly` and finally to `missing`. Check the document status in the Network panel on refresh.

## Link to the product

In `routes/products.tsx`, add `Link` to the Waypoint import, keeping `type RouteProps`.
Replace the product name's `h2` inside the list with this one.

```tsx title="routes/products.tsx" checkpoint="dynamic-routes"
<h2>
  <Link to="/products/:productId" params={{ productId: product.id }}>
    {product.name}
  </Link>
</h2>
```

The template names the same parameter as the route. Try renaming the key in `params`
to `id`. TypeScript can tell from `to` that the link needs `productId`. Change it back.
[Registering the route list](../guides/typescript.md) is optional if you also want to check
templates against your configuration. `Link` fills in the value and encodes it
for the URL. Try opening two products in separate tabs and use **Back to catalog** on either page.

## What you learned

One route can serve all 15 products. The URL identifies the record, and the loader decides
whether it exists. Compare your three changed files with the
[completed chapter](../../examples/storefront/checkpoints/dynamic-routes/)
or run `node checkpoints/create.ts dynamic-routes check-four` at the project root.

Continue to [5. Working with URLs](./working-with-urls.md).
