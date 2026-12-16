---
title: '3. Loading Data'
description: >-
  Write a server loader for the product catalog so the same React component gets its data on a
  direct visit or a link click.
sidebar:
  order: 3
---

Open the catalog from the homepage, then paste its URL into a fresh tab. In both cases Waypoint
knows to render `Products`. How do we make sure that component also has the products it needs,
whichever way we got there?

We'll give the route a server function called a **loader**. We'll start by displaying a count,
follow the data from the loader into our component's props, and then turn the count into a grid of
products.

## Start with the catalog page

Keep using the copy from [Chapter 2](./routes-and-navigation.md). If you're starting here,
[set up the starter](./getting-started.md#start-the-storefront) and run these commands from
`waypoint-outfitters`.

```sh
node checkpoints/create.ts routes-and-navigation my-catalog
cd .work/my-catalog
```

Run `pnpm dev` in your working copy and open `/products`. We'll only edit `routes/products.tsx`.

## Where should we load the products?

If you've fetched data from a React component before, you might be thinking about an effect that
runs when `Products` mounts. We'd need a URL to fetch from, a place to keep the result, and
something to display until it arrives.

But we already know which page the shopper is asking for when Waypoint matches the URL. Why wait for
the component to mount in the browser before we start reading the catalog?

Open `catalog.server.ts`. At the bottom you'll find an async function called `listProducts`. That's
the function we'll call from our loader. The sample returns a fresh copy of an array. In an app with
a database, you could put the query in that same function.

## Count the products

Replace `routes/products.tsx` with the following.

<!-- typecheck
```ts title="catalog.server.ts" group="count"
export declare function listProducts(): Promise<unknown[]>
```
-->

```tsx title="routes/products.tsx" group="count"
import type { RouteProps } from '@reduxjs/waypoint'

import { listProducts } from '../catalog.server'

type Module = typeof import('./products')

export async function loader() {
  const products = await listProducts()
  return { products }
}

export default function Products({ data }: RouteProps<Module>) {
  return (
    <main className="catalog">
      <title>Gear catalog | Waypoint Outfitters</title>
      <h1>Gear catalog</h1>
      <p>We carry {data.products.length} products.</p>
    </main>
  )
}
```

Save and refresh the catalog. You should see “We carry 15 products.” Go home and follow **Browse
gear**. There's the same count again.

Take a closer look at the two exports. Waypoint calls `loader` on the server when it loads this
route. We're awaiting the array because we want it ready when the component renders. The loader
returns a **record**, an object with named fields. We called the field `products`, so the component
reads it from `data.products`.

If you open the catalog in a new tab, the count is already in the HTML. If you follow **Browse
gear**, Waypoint gets the loader result as part of that navigation. Either way, we don't have to
start a fetch from an effect or keep a second copy of the products in React state. We'll use an
effect later for something we can only observe in the browser.

### See what TypeScript knows

Hover over `data.products`. Your editor should show `Product[]`, even though we didn't import
`Product` or write a props interface.

Remember the `Module` type from our layout? This module exports a loader, so `RouteProps<Module>`
can use its return type to work out what's inside `data`. Try changing `return { products }` to
`return { items: products }`. TypeScript should point you to the old field name in the component.
Undo the edit before you continue.

## Show the gear

Look at the first record in `catalog.server.ts`. The Switchback daypack costs `7900` cents. We'll
divide by 100 and use `Intl.NumberFormat` to display `$79.00`. The illustration is already in
`public/products/`, and the `image` field holds the URL we need.

There's one detail worth thinking about before we write the JSX. If a tent sells out, we still want
shoppers to be able to see it. If the catalog itself is empty, we need to say so in place of the
grid. Those are two different decisions, one for the list and one for each item.

Here's the complete `routes/products.tsx`. Keep the imports, module type and loader. Add the price
formatter and replace the component.

<!-- typecheck
```ts title="catalog.server.ts" group="catalog"
type Product = {
  id: string
  name: string
  category: string
  priceCents: number
  image: string
  inventory: number
}

export declare function listProducts(): Promise<Product[]>
```
-->

<!-- oxfmt-ignore -->
```tsx title="routes/products.tsx" group="catalog"
import type { RouteProps } from '@reduxjs/waypoint'

import { listProducts } from '../catalog.server'

type Module = typeof import('./products')

export async function loader() {
  const products = await listProducts()
  return { products }
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Products({ data }: RouteProps<Module>) {
  return (
    <main className="catalog">
      <title>Gear catalog | Waypoint Outfitters</title>
      <h1>Gear catalog</h1>
      <p>From a daypack for the trail to a tent for the whole family.</p>

      {data.products.length === 0 ? (
        <p>We have no gear to show right now. Please check back soon.</p>
      ) : (
        <ul className="products">
          {data.products.map((product) => (
            <li key={product.id}>
              <img src={product.image} width="240" height="200" alt="" />
              <p>{product.category}</p>
              <h2>{product.name}</h2>
              <div className="product-details">
                <strong>{price.format(product.priceCents / 100)}</strong>
                {product.inventory > 0 ? 'In stock' : <span className="sold-out">Out of stock</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
```

The stylesheet takes care of the grid. Each heading already tells the shopper which product they're
looking at, so the illustration has an empty `alt` to avoid announcing the same name twice.

### Check the result

Find the Switchback pack and check its price. Then find the Ridgeline Solo Tent. Its inventory is
zero, so you should see **Out of stock** next to its price. Narrow the window to see how the list
fits a smaller screen.

To try the empty catalog, temporarily add `products.length = 0` just before the loader's `return`.
Save and refresh. Since `listProducts` gives us a fresh array, we've only emptied the copy for this
request. Remove the line and reload to get the products back.

## What reaches the browser?

The `.server.ts` suffix keeps the catalog module on the server. Waypoint's Vite plugin also keeps
the loader there, even though it lives in the same file as the React component.

What about the exact number of daypacks in stock? We only displayed “In stock”, but we returned the
entire product. The browser received the inventory count too.

That's fine for our sample catalog. If your product records include a supplier's cost or a private
note, choose the fields you're willing to share **before returning the record**. Leaving a field out
of the JSX doesn't keep it private.

## Compare your catalog

Stop Vite and run `pnpm typecheck`. To check your version against the completed chapter, run this
from the project root.

```sh
node checkpoints/create.ts loading-data chapter-three
```

Compare your page with `.work/chapter-three/routes/products.tsx`. You can run `pnpm dev` from either
copy.

So far one URL has been enough to load the whole list. What if you want to bookmark just the tent
you're considering? We'll give each product its own URL in [4. Dynamic Routes](./dynamic-routes.md).
