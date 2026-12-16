---
title: '2. Routes and Navigation'
description: >-
  Add a catalog page to Waypoint Outfitters, link to it from the homepage, and share a layout across
  both routes.
sidebar:
  order: 2
---

If you were shopping for a tent, where would you click on our homepage? The only link so far is the
store name, and it takes you right back to the homepage.

Let's add a **Browse gear** link that takes us to a new catalog page at `/products`. We'll share a
header between the two pages and use the browser's developer tools to see what happens when we
follow a link.

## Start with the homepage

Continue in `.work/my-shop` from [Chapter 1](./getting-started.md), or
[make a fresh copy](./getting-started.md#start-the-storefront) of `starter`. If Vite is running,
leave it open. Waypoint will pick up the new routes when you save `routes.ts`.

## Give the catalog a page

Create `routes/products.tsx`. For now we just need enough content to tell the two pages apart.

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

Now we have two route modules, but Waypoint only knows about the homepage. Before we add the new
entry to `routes.ts`, let's look at what the two pages have in common.

## Share the header

Open `routes/home.tsx`. Which parts would you want to keep on screen when you visit the catalog?

The tent illustration and the welcome message belong on the homepage. The store name and navigation
belong on both pages. So do the stylesheet, the icon and the viewport settings. If we were writing
this as a React component tree, we'd probably put those shared pieces in a parent component and
render the current page inside it.

That's exactly what a **layout** does. Create `routes/layout.tsx`.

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

There's a familiar prop here, `children`, but who passes it in? We haven't written anything like
`<Layout><Home /></Layout>`.

Waypoint does that part for us. We'll tell it which pages belong inside `Layout` in a moment. When
the homepage matches, `children` is the homepage. When the catalog matches, it's the catalog. We
choose where to render it, in this case right after the header.

The line `type Module = typeof import('./layout')` might look like we're importing this file into
itself. It's a TypeScript reference to the file's exports, so it doesn't run any code.
`RouteProps<Module>` uses that information to describe the props Waypoint supplies. So far all we're
using is `children`. In the next chapter we'll see why the module type is especially handy when a
page needs data.

## Link to the catalog from home

Replace `routes/home.tsx` with the following. We've moved the shared pieces into the layout and kept
the title here so the two pages can have different browser tab titles.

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

`Link` takes a `to` prop with the URL you want to visit. Both **Browse gear** and **Catalog** go to
`/products`. We styled the first one to look like a button, but if you right-click it you can still
copy its address or open it in a new tab.

## Put the routes together

Replace `routes.ts` with this configuration.

```ts title="routes.ts" group="shop"
import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/layout.tsx', [
    index('./routes/home.tsx'), // /
    route('products', './routes/products.tsx'), // /products
  ]),
])
```

Notice how the nesting here mirrors the React tree. `defineRoutes` takes a list of routes. The first
entry is a layout, and its children are the pages that can appear under the header.

- `layout` adds a parent component without adding anything to the URL.
- `index` is the default child at the parent's own URL. Here that's `/`.
- `route` pairs a **path pattern** with the file that handles it. We write `'products'` relative to
  the parent, so the full URL path is `/products`.

You can read the two paths straight out of the configuration. At `/` we get `Layout` and `Home`. At
`/products` we get `Layout` and `Products`. The layout matches both times.

## Follow a link, then refresh

Run `pnpm typecheck` in your working copy. If Vite isn't running, start it with `pnpm dev`.

Open the homepage and choose **Browse gear**. Look at the address bar and the tab title. Try
**Home**, then **Catalog**, then the browser's Back and Forward buttons. Finally, refresh the
catalog page. The result looks the same, but the browser did different work.

Open the Network panel in your browser's developer tools. Clear the list and choose the **Doc** or
**Document** filter. Follow **Home** and **Catalog** again. You'll see the page change without a new
document request. Refresh, and a request for `/products` appears.

When you open a URL directly, the server sends an HTML document that already contains the layout and
the page. Each `Link` renders an ordinary anchor with an `href`, so you can follow it before React
has even started.

Once React attaches behavior to that HTML, a process called **hydration**, Waypoint can handle the
click. It asks the server for the destination and updates the existing document. This is
**client-side navigation**. Our layout stays mounted and its child changes.

Clear the document filter and try once more. Can you spot the request for the destination? Even on a
client-side navigation the server gets a chance to do work for the next page.

## Compare your routes

To check your result, run this from the project root.

```sh
node checkpoints/create.ts routes-and-navigation chapter-two
```

Compare `routes.ts` and the `routes/` directories in `.work/chapter-two` and `.work/my-shop`. If the
header appears but the page doesn't, look for `{children}` in your layout.

We've given the catalog an address. In [3. Loading Data](./loading-data.md), we'll give the server
something useful to send along with it.
