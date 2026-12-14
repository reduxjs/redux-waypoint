---
title: '3. Loading Data'
sidebar:
  order: 3
---

We can reach the catalog two ways. A shopper might click **Catalog** on the homepage or open
`/products` from a bookmark. Either way, we need the same list of products. Let's make the route
responsible for getting it.

## What you'll learn

- How to read data on the server with a route's `loader`.
- How `RouteProps` connects the loader's return value to the component's `data` prop.
- How to show products, prices, and availability, including what to show when the catalog is empty.

## Start with the catalog page

Continue in the working copy from [Chapter 2](./routes-and-navigation.md). If you need a fresh copy,
run these commands from `waypoint-outfitters` after [setting up the starter](./getting-started.md#start-the-storefront).

```sh
node checkpoints/create.ts routes-and-navigation my-catalog
cd .work/my-catalog
```

Run `pnpm dev` in the copy you're using. Open `/products` and look for **Gear catalog**. We'll only
change `routes/products.tsx` in this chapter.

## Where should we load the products?

You may have written a component that starts a fetch in an effect, stores the result in React state,
and renders again when the request finishes. For this page, we already know when we'll need the
products. As soon as Waypoint matches `/products`, it can start reading the catalog on the server.

The starter's `catalog.server.ts` exports an asynchronous function called `listProducts`. It reads
the sample data that came with the app. In a store with a database, this is where we'd put the query.

To have Waypoint call that function for us, we'll export a **loader** from the route module. Let's
first make sure the data gets all the way to the component by showing a count.

## Count the products

Replace `routes/products.tsx` with this version.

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

Save the file and reload `/products`. You should see **We carry 15 products.** Go home and click
**Browse gear**. You should see the same count.

Follow the value from one function to the other.

1. Waypoint runs `loader` on the server for the matched route.
2. `await listProducts()` gives us the array we need before we render the list.
3. The loader returns a **record**, an object with named fields. We put the array in a field
   called `products` so the component can read it as `data.products`.

We didn't need a separate API endpoint, a loading effect, or a second copy of the list in component
state. Effects are still useful for things like connecting a browser widget to the page. Here, the
URL already tells Waypoint when to load the data.

### See what TypeScript knows

Hover over `data.products` in your editor. TypeScript knows it's an array of `Product` objects.
Where did that type come from?

Just as in our layout, `Module` is the type of this file's exports. This time the file exports a
`loader`, so `RouteProps<Module>` can infer the shape of `data` from what the loader returns.

Try changing `return { products }` to `return { items: products }`. Your editor should flag
`data.products` because the field is now named `items`. Undo that change before continuing.

## Show the gear

Open `catalog.server.ts` and look at the first product. The Switchback daypack costs `7900` cents.
We want the shopper to see `$79.00`. We'll use `Intl.NumberFormat` to format US dollars and divide
the price by 100 before formatting it.

Each product has an image in `public/products/` and an inventory count. A tent with zero units left
still belongs in the catalog. We'll label it **Out of stock**. An empty catalog needs a different
message because there are no products to show at all.

Replace `routes/products.tsx` with the complete file below. The loader stays the same. We're adding
a price formatter and replacing the count with a list.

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

The starter's stylesheet arranges the list in a grid. Each image sits next to a heading with the
product's name, so we used an empty `alt` to avoid repeating the name for screen readers.

### Check the result

- Open `/products` directly. Look for the **Switchback 22L Daypack** at **$79.00**.
- Find the **Ridgeline Solo Tent**. It's out of stock, but you can still see its picture and price.
- Narrow your browser window. The grid should adapt without making you scroll sideways.

To try the empty state, temporarily add `products.length = 0` just before `return { products }` in
the loader. The sample function returns a fresh array, so this only empties the copy for this
request. Save and refresh. You should see the message in place of the grid. Remove the line, save,
and refresh again to bring the products back.

## What reaches the browser?

The `.server.ts` suffix keeps the catalog module on the server. Waypoint's Vite plugin separates
the loader from the component, even though we wrote them in the same file.

The **result** of the loader does reach the browser. Consider the daypack. We display “In stock”,
but we returned the entire product, including the exact number available. A shopper could read that
number even though we didn't print it on the page.

All the sample fields are public. If your database includes a supplier's cost or an internal note,
choose the fields you want to share before returning the record. Leaving a field out of the JSX
doesn't keep it private.

## What you learned

We used a server loader to get the products whenever Waypoint matches `/products`. TypeScript followed
the record we returned into `data`, and the same component handles a full catalog, an unavailable
item, and an empty list.

Stop the development server and run `pnpm typecheck` in your working copy. To compare your result
with the [completed `loading-data` checkpoint](../../examples/storefront/checkpoints/loading-data/),
run this command from `waypoint-outfitters`.

```sh
node checkpoints/create.ts loading-data chapter-three
```

Compare your `routes/products.tsx` with `.work/chapter-three/routes/products.tsx`. You can also run
`pnpm dev` in `.work/chapter-three` to try the completed catalog.

Next we'll give each product a page of its own so a shopper can share a link to a particular tent.
