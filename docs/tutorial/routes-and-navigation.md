---
title: '2. Routes and Navigation'
sidebar:
  order: 2
---

Our homepage invites people to go outdoors, but there's nowhere to go in the store yet. Let's give
the catalog its own URL, `/products`, so a shopper can bookmark it. We'll also put the store name and
navigation above both pages.

## What you'll learn

- How to connect a URL to a route module.
- How to share a layout and choose its default page.
- How to follow a link without reloading the document.

## Start with the homepage

Continue in `.work/my-shop` from [Chapter 1](./getting-started.md). Stop the development server with
Ctrl+C while we move the header and change the route list.

If you're joining here, follow the [starter setup](./getting-started.md#start-the-storefront) first.
The starting checkpoint is `starter`. All file paths below are relative to your working copy.

## Give the catalog a page

For now, let's make sure we can get to the catalog. A heading and a short introduction will let us
recognize it when we arrive. Create `routes/products.tsx`.

```tsx title="routes/products.tsx" group="shop"
export default function Products() {
  return (
    <main className="catalog">
      <title>Gear catalog | Waypoint Outfitters</title>
      <h1>Gear catalog</h1>
      <p>From a daypack for the trail to a tent for the whole family.</p>
    </main>
  )
}
```

The file exports an ordinary React component. How will Waypoint know which URL should show it?
Our app uses config-based routing, so we'll add an entry in `routes.ts`. Before we do, let's decide
where the header belongs.

## Share the header

The wordmark currently lives in `Home`. We could copy it into `Products`, but then we'd have two
places to edit every time we added a link. Both pages can share a parent component called a **layout**.

Create `routes/layout.tsx`. Move the stylesheet import, viewport settings, icon, and wordmark here.
We'll keep the page titles in the individual routes so the browser tab tells us which page we're on.

<!-- typecheck
```ts title="styles.d.ts" group="shop"
declare module '*.css'
```
-->

```tsx title="routes/layout.tsx" group="shop"
import { Link, type RouteProps } from '@reduxjs/waypoint'

import '../storefront.css'

type Module = typeof import('./layout')

export default function Layout({ children }: RouteProps<Module>) {
  return (
    <>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/summit.svg" />

      <header className="site-header">
        <Link className="wordmark" to="/">
          <img src="/summit.svg" width="52" height="40" alt="" />
          Waypoint Outfitters
        </Link>
        <nav aria-label="Main">
          <Link to="/">Home</Link>
          <Link to="/products">Catalog</Link>
        </nav>
      </header>
      {children}
    </>
  )
}
```

A layout has a place for the current page. Here it's `{children}`, just after the header. Waypoint
supplies the matching child as that prop. When we're on the homepage, the layout renders `Home`
there. On the catalog page, it renders `Products` instead.

`Module` describes the exports of `routes/layout.tsx`. `RouteProps<Module>` gives the layout the props
Waypoint passes to it, including `children`. The `typeof import('./layout')` expression only supplies
a type. It doesn't load a second copy of the component.

The links use `Link` from `@reduxjs/waypoint`. Give `to` the URL a shopper should see in the address bar.
For example, `<Link to="/products">Catalog</Link>` produces an ordinary link with `href="/products"`.

## Link to the catalog from home

Replace `routes/home.tsx`. Keep the illustration and welcome message, remove the header we just moved,
and give shoppers a prominent link to browse the gear.

```tsx title="routes/home.tsx" group="shop"
import { Link } from '@reduxjs/waypoint'

export default function Home() {
  return (
    <main className="welcome">
      <title>Waypoint Outfitters</title>
      <h1>Take the long way.</h1>
      <p>Outdoor gear for day hikes, weekends at camp, and the miles in between.</p>
      <Link className="shop-link" to="/products">
        Browse gear
      </Link>
    </main>
  )
}
```

**Browse gear** looks like a button, but it takes us to another URL. Using a link means a shopper can
copy its address or open it in a new tab.

## Put the routes together

Now we can tell Waypoint which pages share the header. Replace `routes.ts` at the top of your copy.

```ts title="routes.ts" group="shop"
import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/layout.tsx', [
    index('./routes/home.tsx'), // /
    route('products', './routes/products.tsx'), // /products
  ]),
])
```

`defineRoutes` takes the route tree. The starter's Vite configuration already passes it to
`waypoint({ routes })`, so we can leave `vite.config.ts` alone.

Read the tree from the outside in.

- `layout` wraps both children in `routes/layout.tsx`. It doesn't add a segment to the URL.
- `index` picks the default child at the parent's own URL. Here that's `/`.
- `route` pairs the path pattern `products` with the route module `./routes/products.tsx`.
  The pattern is relative to the parent, so we write `'products'` here and link to `'/products'`.

The pattern describes **where** the page appears. The module is the file that says **what** to
render there. We could change the pattern to `'gear'` without renaming the file. We'd also have
to update our links to point to `/gear`.

## Follow a link, then refresh

From your working copy, check the new files and start Vite again.

```sh
pnpm typecheck
pnpm dev
```

Open the local URL. Choose **Browse gear**. The address should end in `/products`, and you should see
**Gear catalog** under the same header. Use **Home** to return, then use **Catalog** to get back.
Try the browser's Back and Forward buttons too.

Now open `/products` directly in a new tab. The server matches the layout and the catalog route and
returns HTML for both. A refresh makes the same kind of request. The shopper doesn't have to visit
the homepage first.

Once React is running, an ordinary click on one of our links works differently. Waypoint asks the
server for the destination and updates the existing document. The shared layout stays mounted while
its child changes. This is **client-side navigation**.

### Try it in the browser

Open the browser's developer tools and select the Network panel. Clear the list and choose the
**Doc** or **Document** filter. Click **Home**, then **Catalog**. The URL and page change, but you
shouldn't see a new document request. Refresh the browser and you'll see one for `/products`.

Clear the filter and follow the links again. Can you find the requests for the two pages? Client-side
navigation still talks to the server.

## What you learned

The route tree chooses both a layout and a page for each URL. The layout decides where to put the
page by rendering `children`. `Link` gives visitors a real URL and lets Waypoint update the page
without replacing the whole document.

The completed checkpoint is [`routes-and-navigation`](../../examples/storefront/checkpoints/routes-and-navigation/).
To compare it with your work, run this command from the project root, `waypoint-outfitters`.

```sh
node checkpoints/create.ts routes-and-navigation chapter-two
```

Compare `routes.ts` and the `routes/` folders in `.work/chapter-two` and `.work/my-shop`. Keep working
in `my-shop` if you're happy with your result.

In [3. Loading Data](./loading-data.md), we'll fill the catalog with products from the server.
