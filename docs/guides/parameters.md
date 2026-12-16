---
title: Route Parameters and Search Parameters
description: >-
  Read route and search parameters, build links with dynamic values, and use GET forms to make
  filters and searches bookmarkable.
---

Read `params` for values captured by the route pattern and `search` for the query string. For a
route declared as `route('books/:id', './book.tsx')`, a request for `/books/42?tab=reviews&page=2`
gives you `params.id === '42'` and `search.page === '2'`.

## Check a path parameter

Waypoint decodes parameter values. Your loader decides whether a string identifies a valid record.
For numeric IDs, check the format before converting.

```tsx title="book.tsx"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

export function loader({ params, search }: LoaderArgs) {
  const id = params.id
  if (!id || !/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    return new Response('Invalid book ID', { status: 400 })
  }

  return { id: Number(id), tab: search.tab === 'reviews' ? 'reviews' : 'details' }
}

export default function Book({ data }: RouteProps<typeof import('./book')>) {
  return (
    <h1>
      Book {data.id} / {data.tab}
    </h1>
  )
}
```

The view can also read the original `params` and `search`. A path like `/files/a%2Fb` matched by
`files/:name` gives `params.name` the single value `'a/b'`. For `files/*`, `params['*']` can contain
several segments or an empty string. Check decoded values before passing them to another service or
using them as file paths.

## Handle repeated and missing values

For `?tag=red&tag=blue&q=`, `search.tag` is an array in URL order, `search.q` is the empty string,
and `search.page` is `undefined`. Normalize each field according to how you use it.

```ts
import type { LoaderArgs } from '@reduxjs/waypoint'

export function loader({ search }: LoaderArgs) {
  const tags = typeof search.tag === 'string' ? [search.tag] : (search.tag ?? [])
  const q = typeof search.q === 'string' ? search.q.trim() : ''
  const page = typeof search.page === 'string' ? Number(search.page) : 1

  return { tags, q, page: Number.isSafeInteger(page) && page > 0 ? page : 1 }
}
```

This accepts multiple tags, ignores a repeated search term, and defaults an invalid page to 1. To
generate a URL, [`Link`](./navigation.md) accepts strings, numbers, and booleans in `search`. For
repeated keys, use `URLSearchParams` in the destination string or submit multiple fields.

## Submit a search

Use a GET `Form` when the visitor supplies part of the URL. The browser can submit it before
hydration. After hydration Waypoint handles eligible same-window submissions as navigations.

```tsx title="products.tsx"
import { Form, Link, type RouteProps } from '@reduxjs/waypoint'

export default function Products({ search }: RouteProps<typeof import('./products')>) {
  const q = typeof search.q === 'string' ? search.q : ''

  return (
    <Form method="get" action="/products">
      <label>
        Find a product
        <input key={q} type="search" name="q" defaultValue={q} />
      </label>
      <input type="hidden" name="sort" value="price" />
      <button>Search</button>
      <Link to="/products">Clear filters</Link>
    </Form>
  )
}
```

Searching for `wool` opens `/products?q=wool&sort=price`. Read those fields in the products loader
to filter results. The input's `key` resets its default when Back or Forward changes `q`.

- Omit `action` to submit to the current URL. An explicit destination supports relative paths and
  absolute templates with `params`, like `Link`.
- The submitted fields replace the **entire query** and keep the destination fragment. Use hidden
  inputs for filters you want to retain. Disabled controls and unchecked checkboxes are omitted. A
  named submit button adds its value when clicked.
- Each search adds a history entry by default. Use `replace` and `scroll` as on a link, and
  `useNavigation` for progress. To save changes on the server, use a
  [mutation form](./forms-and-validation.md) instead.
