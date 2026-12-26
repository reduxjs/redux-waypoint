---
title: File-Based Routing
description: >-
  Define routes with files and directories in Redux Waypoint. Map filenames to URL segments, dynamic
  parameters, nested layouts, and catch-all pages.
---

Use file-based routing when you want the directory structure to determine your URLs. The same route
modules, loaders, and components work with either routing style.

With `waypoint()` and no `routes.ts` or `routes.js` at the Vite root, add files under `routes/`.

```text
routes/
  layout.tsx
  index.tsx
  about.tsx
  books/
    layout.tsx
    index.tsx
    [id]/
      index.tsx
    [...]/
      index.tsx
```

- `index.tsx` renders at `/` and `about.tsx` at `/about`. Both appear inside the root layout.
- `books/index.tsx` renders at `/books`. The books layout wraps it and the pages beneath it.
- `books/[id]/index.tsx` matches `/books/42` and supplies `params.id`.
- `books/[...]/index.tsx` handles the remaining paths under `/books`.

## Share UI across a directory

Render `children` in `layout.tsx` to place the matched child.

```tsx title="routes/books/layout.tsx" route
import { Link } from '@reduxjs/waypoint'

export default function Books({ children }: Route.Props) {
  return (
    <section>
      <Link to=".">All books</Link>
      {children}
    </section>
  )
}
```

Removing this layout keeps the `/books` prefix. The pages still render inside the root layout. A
directory without a layout just contributes path segments.

## Capture part of the path

Use a directory like `[id]/` for a single segment. A file named `[id].tsx` won't work. For multiple
segments, use a final `[...]/` directory. Its anonymous splat is available as `params['*']`. Here's
a catch-all with its own HTTP status.

```tsx title="routes/books/[...]/index.tsx" route
import { response } from '@reduxjs/waypoint'

export function loader() {
  return response({}, { status: 404 })
}

export default function Missing({ params }: Route.Props) {
  return <p>No book page for {params['*']}.</p>
}
```

At `/books/old/42` this renders inside the books layout with `'old/42'`. An exact index wins over an
empty splat. A single unknown ID still matches `[id]`, so handle missing records there too.
[Route ranking](./routing.md#match-dynamic-segments-and-splats) works the same for both styles.

## Serve data at a URL

Use `.api.ts` or `.api.js` for an [API route](./api-routes.md). For example,
`books/[id]/reviews.api.ts` serves `/books/42/reviews` and `authors/index.api.ts` serves `/authors`.
Export a loader from each file. Parent middleware runs, but only the API route's loader supplies the
response.

## Keep helpers out of the route tree

Discovery looks for pages in `.tsx` and `.jsx` files. A
[Server Component](./react-server-components.md) like `about.server.tsx` defines the same URL as
`about.tsx`. Choose one. Likewise, `about/index.tsx` and `about.tsx` compete for `/about`.

Keep reusable JSX outside the scanned directory or in a dot-prefixed subdirectory. Discovery skips
hidden entries and `node_modules`. You can keep ordinary `.ts` and `.server.ts` helpers next to a
page.

## Use a different directory

Set `routesDir` to choose file-based routing explicitly, even with a root `routes.ts` present.

```ts title="vite.config.ts"
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [waypoint({ routesDir: 'src/pages' })] })
```

Use a directory beneath the project root and outside Vite's public directory. Choose either
`routesDir` or a `routes` manifest. Waypoint won't merge the two.
