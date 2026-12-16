---
title: Routing and navigation
sidebar:
  label: Routing
  order: 1
---

## Configure routes

The [todo app's Vite configuration](../../examples/basic/vite.config.ts) calls `waypoint()`.
Waypoint looks for [`routes.ts`](../../examples/basic/routes.ts) at the Vite project root and reads
its `routes` export.

```ts title="routes.ts"
import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    index('./routes/todos.tsx'),
    route('todos/:id', './routes/todo.tsx'),
  ]),
])
```

The [todo list](../../examples/basic/routes/todos.tsx) appears at `/` and the detail page at
`/todos/1` for todo 1. Both pages share the layout in `routes/root.tsx`. You can keep other files in
`routes/` without giving them URLs. Only the entries in `routes.ts` define routes.

You can import other modules to build the list. During development, Waypoint watches the
configuration and its local imports. You can also use the type of `routes` to
[check links in TypeScript](./typescript.md).

## Work with URLs

- **Nest pages under a shared layout.** In the
  [project workspace](../../examples/ancestor-data/routes.ts), the overview is the index at
  `/projects/:projectId`. The tasks page adds `/tasks` to that URL.
- **Keep filters in the URL.** The
  [book catalog](../../examples/file-routing/routes/books/layout.tsx) links to a genre using
  `search`. The [list loader](../../examples/file-routing/routes/books/index.tsx) checks the values
  and chooses a sort order.

## Search a product catalog

Use a GET `Form` when the visitor fills in part of the URL. For example, a search for `wool` should
open `/products?q=wool` so the visitor can bookmark the results or share them with a friend.

In an app with a `/products` route, put the search in the route's loader. Waypoint passes the
decoded query to the loader as `search`. A field sent once is a string, a repeated field is an array
in submission order, and an omitted field is `undefined`. This catalog uses a single search term.

```tsx title="routes/products.tsx"
import { Form, Link, type LoaderArgs, type RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./products')

export function loader({ search }: LoaderArgs) {
  const q = typeof search.q === 'string' ? search.q : ''
  const products = ['Cotton shirt', 'Wool hat', 'Wool socks']

  return {
    q,
    matches: products.filter((name) => name.toLowerCase().includes(q.toLowerCase())),
  }
}

export default function Products({ data }: RouteProps<Module>) {
  return (
    <>
      <Form method="get" action="/products">
        <label>
          Find a product
          <input key={data.q} type="search" name="q" defaultValue={data.q} />
        </label>
        <button>Search</button>
      </Form>
      <Link to="/products">Show all products</Link>
      <ul>
        {data.matches.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </>
  )
}
```

Search for `wool`, then `shirt`. Press Back to see the hat and socks again. The input's `key`
applies the new default value when the URL's search term changes.

- **Use a GET `Form`** for searches and filters. Write `<Form method="get">` to submit to the
  current URL. An explicit `action` resolves like a `Link`, including route-relative paths and
  templates with `params`.
- **Use a `Link`** when you already know the destination, like “Show all products”.
- **Use a [mutation `Form`](./data.md#calling-an-action)** such as `<Form action={actions.save}>` to
  change data and show the action's result. Leave off `method` for these forms.

A GET submission replaces the entire query and keeps the destination's fragment. Use a hidden input
to carry a filter forward. The browser includes the clicked button's name and value, skips disabled
fields and unchecked checkboxes, and sends empty text as an empty string.

Before hydration or without JavaScript, the browser loads the results page. After hydration,
Waypoint handles eligible same-window searches like other navigations. Use `useNavigation` for
pending feedback. Each search adds a history entry by default. Set `replace` to update the current
entry instead. The `scroll` option works like it does on `Link`.

## File-based routing

The [book catalog](../../examples/file-routing/vite.config.ts) also calls `waypoint()`. It has no
`routes.ts` or `routes.js`, so Waypoint discovers routes in `routes/`. Compare the
[book detail route](../../examples/file-routing/routes/books/[bookId]/index.tsx) with the
[catch-all route](../../examples/file-routing/routes/[...]/index.tsx) for unmatched paths.

To use file-based routing even when `routes.ts` exists, set `waypoint({ routesDir: 'routes' })`. See
[how the Vite plugin chooses routes](../api/index.md#how-the-vite-plugin-chooses-routes) for the
full set of options.

[All guides](./index.md)
