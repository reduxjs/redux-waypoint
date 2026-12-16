---
title: '9. Reusable Components'
description: >-
  Reuse product cards across the catalog and detail pages and give a recommendations component its
  own data loader.
sidebar:
  order: 9
---

If you're buying a tent, you might also want a lantern. We'd like to show a couple of suggestions
below the reviews, with the same illustration, price and stock information as the catalog.

The catalog already has a list of products. On the detail page, we'd like to be able to recommend a
lantern just by supplying its ID. Let's separate the job of displaying a card from the job of
looking up an item.

Start with `progressive-rendering`. For a fresh copy, run
`node checkpoints/create.ts progressive-rendering cards` and open `.work/cards`.

## Extract the card first

Open `routes/products.tsx` and find the `li` inside `data.products.map`. Everything it displays
comes from one product. That's a good candidate for a React component.

Create `components/ProductCard.tsx` alongside the supplied `OrderSummary.tsx`. Move the price
formatter and list item here.

```tsx title="components/ProductCard.tsx" checkpoint="reusable-components"
import type { Product } from '../catalog.server'

import { Link } from '@reduxjs/waypoint'

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductCard({ product }: { product: Product }) {
  return (
    <li>
      <img src={product.image} width="240" height="200" alt="" />
      <p>{product.category}</p>
      <h2>
        <Link to="/products/:productId" params={{ productId: product.id }}>
          {product.name}
        </Link>
      </h2>
      <div className="product-details">
        <strong>{price.format(product.priceCents / 100)}</strong>
        {product.inventory > 0 ? 'In stock' : <span className="sold-out">Out of stock</span>}
      </div>
    </li>
  )
}
```

We import the `Product` type from a server module. TypeScript removes the type import, so the
browser doesn't get the code that reads the catalog.

In `routes/products.tsx`, import `ProductCard` from `../components/ProductCard`. Remove the old
price formatter and replace the `ul` in the nonempty branch with this one. Keep `Link` in the
imports because we still use it for the filters and sorting.

```tsx title="routes/products.tsx" checkpoint="reusable-components"
<ul className="products">
  {data.products.map((product) => (
    <ProductCard key={product.id} product={product} />
  ))}
</ul>
```

Run `pnpm dev` and visit `/products`. The page should look exactly as it did before. The catalog
loader still reads the list once. Asking each card to fetch its own product here would mean 15 extra
lookups for data we already have.

## Load a suggestion by ID

For the product page, we could extend its loader to look up both recommendations. But then we'd have
to decide how to handle a slow or missing recommendation every time we wanted to show one on a
different page.

Waypoint can manage that part for us. A **managed component** can have a loader of its own. The Vite
plugin looks in `components/` by default. It left `ProductCard` alone because that file just exports
a view. This time we'll export both a default view and a loader.

Create `components/Recommendation.tsx`.

```tsx title="components/Recommendation.tsx" checkpoint="reusable-components"
import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'
import ProductCard from './ProductCard'

type Module = typeof import('./Recommendation')
type Inputs = { productId: string }

export async function loader({ props }: ComponentLoaderArgs<Inputs>) {
  if (typeof props.productId !== 'string' || !props.productId) throw new Error('Missing product ID')
  const product = await findProduct(props.productId)
  if (!product) throw new Error('Unknown recommendation')
  return { product }
}

export function Pending() {
  return <li role="status">Finding gear…</li>
}

export function ErrorBoundary() {
  return <li>Recommendation unavailable.</li>
}

export default function Recommendation({ data }: ComponentProps<Module, Inputs>) {
  return <ProductCard product={data.product} />
}
```

There's one new piece of information in the loader arguments. The parent chooses the ID by writing
`<Recommendation productId="firefly" />`, so the loader reads `props.productId`.
`ComponentLoaderArgs<Inputs>` describes those caller props. A browser can request a recommendation
independently, so the loader still checks the ID and looks up the record.

How does TypeScript know the parent doesn't have to pass `data` too? The starter includes
`components/` in the app project and sets `jsxImportSource` to `@reduxjs/waypoint`. With those JSX
types, `ComponentProps<Module, Inputs>` lets the caller supply just the inputs. Inside the view,
`data` is inferred from the loader, just like it is on a route.

## Try two recommendations

In `routes/product.tsx`, import `Recommendation` from `../components/Recommendation`. Below the
reviews' closing `</Suspense>`, add the following. We'll suggest a lantern and a mug most of the
time, with a different choice if you're looking at either one.

```tsx title="routes/product.tsx" checkpoint="reusable-components"
<h2>Pairs well with</h2>
<ul className="products">
  <Recommendation productId={product.id === 'firefly' ? 'alder-2' : 'firefly'} />
  <Recommendation productId={product.id === 'alder-mug' ? 'eddy-flask' : 'alder-mug'} />
</ul>
```

Open `/products/alder-2` and follow the lantern link. What replaced the lantern in the
recommendations? Now try passing `productId="missing"` to just the first recommendation.

The other card and the main product should still work. Waypoint can show `Pending` while one
recommendation loads and its `ErrorBoundary` if the lookup fails. These exports are optional, and
with our local catalog the pending state may be too brief to notice.

Restore the expression and run `pnpm typecheck` in another terminal. You can compare the routes and
components with `node checkpoints/create.ts reusable-components check-nine`.

The two components have different reasons to exist. `ProductCard` knows how to display a product.
`Recommendation` knows how to get one from an ID and what to do if it can't. That's a useful
question to ask the next time you extract a component. Does it already have what it needs, or should
it be able to load something on its own?

We've spent several chapters working with a cart that remembers us. In
[10. Authentication and Sessions](./authentication-and-sessions.md), we'll see how that works and
use the same session to sign in.
