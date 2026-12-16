---
title: React Server Components
description: >-
  Render JSX on the server with Redux Waypoint. Use server-only libraries and include interactive
  React components where visitors need them.
---

Use a Server Component when you want to render some JSX entirely on the server. For example, you can
format an article with a server-only library and send just the rendered content to the browser.

Give the file a `.server.tsx` suffix. A route can point to it directly.

```ts title="routes.ts"
import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([route('articles/:slug', './article.server.tsx')])
```

<!-- typecheck
```ts group="article" title="articles.server.ts"
export declare function readArticle(slug: string): Promise<{ title: string; body: string }>
```
-->

```tsx title="article.server.tsx" group="article"
import type { RouteProps } from '@reduxjs/waypoint'
import { readArticle } from './articles.server'

export default async function Article({ params }: RouteProps<typeof import('./article.server')>) {
  if (!params.slug) throw new Error('Missing slug')

  const article = await readArticle(params.slug)
  return (
    <article>
      <h1>{article.title}</h1>
      <p>{article.body}</p>
    </article>
  )
}
```

Here `readArticle` is your application's server function. It can use dependencies that the browser
can't load. An async component can await its result during rendering. If you need to set a 404
status or redirect based on that lookup, do the lookup in a [route loader](./data.md) before
rendering.

## What runs in the browser?

Waypoint can **server render** both kinds of components into the first HTML document.

- An ordinary `.tsx` component can also run in the browser. React hydrates the HTML so hooks and
  event handlers work. Avoid reading `window` during the initial render.
- A `.server.tsx` component runs only on the server. React sends its rendered output along with
  references to interactive components. On client-side navigation the browser receives new React
  output without loading a new HTML document.

The Vite plugin establishes these boundaries from filenames and module exports. Keep server-only
helpers in `.server.ts` files. A client view can use them in a loader or action, since Waypoint
separates those exports from the view. Importing them into browser rendering code is an error.

## Add an interactive control

Move state and event handlers into a regular component. This one accepts content from its parent.

```tsx title="Disclosure.tsx" group="disclose"
import { useState, type ReactNode } from 'react'

export default function Disclosure({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)

  return (
    <section>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        Details
      </button>
      {open && children}
    </section>
  )
}
```

Import the interactive component into the Server Component. The server decides what goes inside the
disclosure and the browser decides when to show it.

```tsx title="Details.server.tsx" group="disclose"
import Disclosure from './Disclosure'

export default function Details({ updated }: { updated: Date }) {
  return (
    <Disclosure>
      <p>Last updated {updated.toUTCString()}</p>
    </Disclosure>
  )
}
```

Pass values React can serialize across that boundary. A callback defined in the Server Component
can't handle a click in the browser. Keep private values out of both the rendered output and the
props passed to client components.

Opening this disclosure reveals content the server already produced. To start a loader **on
opening**, render a [managed component](./components.md#load-data-without-navigating) inside the
conditional in `Disclosure.tsx`. Its view is interactive and its loader stays on the server.

## Mix server and client routes

A layout of either kind can render `children`. For instance, a client layout can keep a sidebar open
while navigation replaces a server-rendered child. Render the supplied child instead of importing a
Server Component from the client module.

A server-only route can export a loader and a selector. Its data stays on the server unless you pass
it on. A client descendant can't read it with [`useRouteData`](./parent-route-data.md). Keep
[actions](./actions.md) on a route with a client view so the route can receive the callable
`actions` prop.
