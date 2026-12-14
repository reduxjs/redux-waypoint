---
title: '9. Reusable Components'
sidebar:
  order: 9
---

We'd like to show two pieces of gear that go well with a product. The catalog already has
everything it needs to draw each card. On the detail page we only have IDs for the suggestions.
Should the same component fetch data in both places?

## What you'll learn

- Reuse a view without repeating its data request.
- Give a managed component its own server loader and fallbacks.

Start with `progressive-rendering`. For a new copy run
`node checkpoints/create.ts progressive-rendering cards` and open `.work/cards`.

## Extract the card first

Create `components/ProductCard.tsx` alongside the supplied `OrderSummary.tsx`.
Move the catalog's formatter and list item into it.
The type import describes the product without importing any server code into the browser.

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

In `routes/products.tsx`, import `ProductCard` from `../components/ProductCard`. Remove the price
formatter and replace the list inside the nonempty branch with this one.

```tsx title="routes/products.tsx" checkpoint="reusable-components"
<ul className="products">
  {data.products.map((product) => (
    <ProductCard key={product.id} product={product} />
  ))}
</ul>
```

Run `pnpm dev` and check `/products`. It's still one catalog lookup. The card just
renders the object it receives.

## Load a suggestion by ID

Create `components/Recommendation.tsx`. The Vite plugin discovers components in `components/`
by default. A default view with a `loader` export tells Waypoint to manage this component.
Waypoint starts its loader when the page renders the recommendation. A card added later in
the browser can request its own data without loading the whole page again.

```tsx title="components/Recommendation.tsx" checkpoint="reusable-components"
import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'
import ProductCard from './ProductCard'

type Module = typeof import('./Recommendation')
type Inputs = { productId: string }

export async function loader({ props }: LoaderArgs<Module, unknown, Inputs>) {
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

`Inputs` describes what a caller writes in JSX. The third type argument to `LoaderArgs`
makes those values available as `props`. We use `unknown` for the store because the loader
doesn't read it. An independent request can arrive from the browser, so check the ID at
runtime and confirm the product exists.

`ComponentProps` tells the view about `data`. The starter includes `components/` in the app's
TypeScript project and sets `jsxImportSource` to `@reduxjs/waypoint`. That lets TypeScript
check the props the caller supplies separately from the ones Waypoint supplies. The parent
passes just `productId`, and Waypoint passes the loaded product to the view in `data`.

The optional `Pending` and `ErrorBoundary` exports apply to one suggestion, so a bad ID
doesn't need to take down the page.

## Try two recommendations

In `routes/product.tsx`, import `Recommendation` from `../components/Recommendation`.
Below the reviews' closing `</Suspense>`, add these suggestions. We'll pair most products
with a lantern and a mug, substituting a different item to avoid recommending the current one.

```tsx title="routes/product.tsx" checkpoint="reusable-components"
<h2>Pairs well with</h2>
<ul className="products">
  <Recommendation productId={product.id === 'firefly' ? 'alder-2' : 'firefly'} />
  <Recommendation productId={product.id === 'alder-mug' ? 'eddy-flask' : 'alder-mug'} />
</ul>
```

Run `pnpm typecheck` in another terminal. Visit `/products/alder-2` and follow the lantern link.
Temporarily pass `productId="missing"` to just the first recommendation. Verify the other
card still works, then restore the expression.

Use an ordinary component when the parent already has the data. Choose a managed one when
it makes sense to load and recover independently. Run `node checkpoints/create.ts reusable-components check-nine`
at the project root and compare the `routes/` and `components/` folders.

Continue to [10. Authentication and Sessions](./authentication-and-sessions.md).
