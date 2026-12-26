---
title: Routing
description: >-
  Configure Redux Waypoint routes in TypeScript. Match URLs to React components, nest pages under
  layouts, and define index routes.
---

Routes tell Waypoint which module handles a URL. Define them together in `routes.ts`. The path you
give a route and the location of its file are independent.

## Configure routes

```ts title="routes.ts"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  index('./routes/home.tsx'),
  route('about', './routes/about.tsx'),
  route('books/:id', './routes/book.tsx'),
])
```

The index renders at `/`. The second route matches `/about`, and the third matches paths like
`/books/42`. Each file is a **route module**. For a page, its default export is the component to
render.

```tsx title="routes/book.tsx" route
export default function Book({ params }: Route.Props) {
  return <h1>Book {params.id}</h1>
}
```

You can add a [loader](./data.md), [actions](./actions.md), or [middleware](./server.md) to the same
module. Only files in the route configuration get URLs, so other components can live alongside the
routes that use them. To serve JSON or a file at a URL, define an [API route](./api-routes.md) with
a loader and no default component.

The [generated types](./typescript.md) connect `Route.Props` to this module's exports. If another
route needs to [read this route's data](./parent-route-data.md), you can also export a `routeId`
from the module.

The Vite plugin reads the named `routes` export automatically.

```ts title="vite.config.ts"
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [waypoint()] })
```

Put `routes.ts` at the Vite project root. Relative module filenames resolve from that root, even
when you import part of the configuration from a subdirectory. Waypoint also recognizes `routes.js`.
Having both files or an invalid configuration is an error. You can import other modules to build the
route list. During development the plugin watches the configuration and its local imports.

## Nest pages under a layout

Use relative paths without a leading slash in `route`. Give it a third argument to add child routes.
Each child path extends its parent's path. Use `layout` for a shared parent that adds no path
segment.

```ts title="routes.ts"
import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./shell.tsx', [
    index('./home.tsx'),
    route('projects/:id', './project.tsx', [
      index('./overview.tsx'),
      route('tasks', './tasks.tsx'),
    ]),
  ]),
])
```

| URL                  | Components, from the outside in |
| -------------------- | ------------------------------- |
| `/`                  | Shell, Home                     |
| `/projects/42`       | Shell, Project, Overview        |
| `/projects/42/tasks` | Shell, Project, Tasks           |

Render `children` in **each** parent where the next matched component should appear. For example,
`shell.tsx` can wrap `children` in a `main` element. The project can add navigation.

```tsx title="project.tsx" route
import { Link } from '@reduxjs/waypoint'

export default function Project({ children }: Route.Props) {
  return (
    <>
      <nav>
        <Link to=".">Overview</Link>
        <Link to="tasks">Tasks</Link>
      </nav>
      {children}
    </>
  )
}
```

The project navigation can stay mounted as you switch between the two children. An `index` is a leaf
that fills the parent's slot at its own URL. Without the overview index, `/projects/42` renders the
project itself. A pathless `layout` alone never creates a destination.

## Match dynamic segments and splats

```ts title="routes.ts"
import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('files/new', './new-file.tsx'),
  route('files/:id', './file.tsx'),
  route('files/*', './folder.tsx'),
  route('*', './not-found.tsx'),
])
```

A `:name` captures one segment. A final `*` captures the remaining path, including slashes, in
`params['*']`. It can match an empty remainder. Both markers occupy a whole segment.

Waypoint compares matches from left to right. Static segments beat dynamic ones, which beat splats.
An exact ending beats an empty splat. Here `/files/new` opens the new file page, `/files/42` opens a
file, and `/files/photos/lake.jpg` gives the folder `'photos/lake.jpg'`. You can't resolve a tie
like `files/:id` and `files/:name` by reordering them. `defineRoutes` rejects ambiguous
destinations.

A catch-all is a regular route. [Set a 404 status](./responses-and-redirects.md) in its loader if it
represents a missing page.

## Work with URLs

Use [`Link` or `useNavigate`](./navigation.md) to fill a path template. Your application
[checks decoded parameters](./parameters.md) before using them.

### Search a product catalog

Query strings don't require additional routes. A [GET form](./parameters.md#submit-a-search) can
send `/products?q=wool` to the same route that handles `/products`.

## File-based routing

If neither configuration file exists, the plugin discovers routes under `routes/`.
[File-Based Routing](./file-based-routing.md) explains the filename conventions. To supply a
manifest from another location or choose a different directory, see
[how the plugin chooses routes](../api/index.md#how-the-vite-plugin-chooses-routes).
