---
title: Loaders and Selectors
description: >-
  Load data on the server for routes and managed components, then use selectors to choose what your
  React views receive.
---

A loader reads data on the server for a route or [managed component](./components.md). Return a
plain object with a field for each value you need. Waypoint passes the data to the default
component, including on the first visit.

<!-- typecheck
```ts group="books" title="library.server.ts"
export declare function findBook(id: string): Promise<{ title: string; authors: string[] } | null>
```
-->

```tsx title="book.tsx" group="books"
import { response, type LoaderArgs, type RouteProps } from '@reduxjs/waypoint'
import { findBook } from './library.server'

export async function loader({ params }: LoaderArgs) {
  const book = params.id && (await findBook(params.id))
  if (!book) return response({ book: null }, { status: 404 })

  return { book }
}

export default function Book({ data }: RouteProps<typeof import('./book')>) {
  if (!data.book) return <p>Book unavailable.</p>
  return <h1>{data.book.title}</h1>
}
```

For a route like `books/:id`, `findBook` is your server lookup by ID. It returns a title and authors
or `null`. The [`response` helper](./responses-and-redirects.md) sets the HTTP status while letting
the component render. TypeScript infers both branches from the loader.

## What does a loader receive?

- `params` and `search` contain the [decoded URL values](./parameters.md).
- `request` is a Fetch `Request`. Read headers or pass `request.signal` to work that can stop when
  the page is no longer needed.
- `context` gives you [values set by middleware](./server.md) for this request.
- `store` is the request's [Redux store](./redux.md). You can ignore it if you're just reading data.

After middleware, Waypoint starts the matched route loaders together. A child loader can't depend on
its parent finishing first. Use [parent route data](./parent-route-data.md) in the view or selector,
or do shared work in middleware if the loaders themselves need it.

The Vite plugin keeps the loader and server-only imports out of browser code. **The complete loader
record reaches a client view**, even when you display only one field. Pick the public fields on the
server before returning them.

## Derive the displayed data

Export a synchronous `select` function to change what the component gets in `data`. For example, add
this export to `book.tsx` to format the author list for the view.

```ts group="books"
import type { SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./book')

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  const { book } = loaderData
  return { book, byline: book?.authors.join(', ') ?? '' }
}
```

The view can now render `data.byline`. When a book exists, `loaderData.book.authors` still holds the
original array. A selector's return value **replaces** the default `data`, so include `book` if the
view still needs it. With no loader, `loaderData` is an empty record.

The first argument is the current Redux state. A selector can combine it with `loaderData`,
`params`, and `search`. Client views can run selectors again in the browser when state changes. Keep
them pure. Put network requests in loaders and use selectors to compute values from data you already
have.

## What happens to promises?

```ts
import type { LoaderArgs } from '@reduxjs/waypoint'

export function loader({ request }: LoaderArgs) {
  const status = fetch('https://example.org/status', { signal: request.signal }).then(
    (reply) => reply.status,
  )

  return { status }
}
```

Here `loaderData.status` is a `Promise<number>`. Without a selector, `data.status` is a number.
Waypoint waits for the top-level fields of `data` before showing the view. It doesn't recursively
resolve promises inside arrays or nested objects. A selector can call `read(loaderData.status)` to
wait for the number, or omit it to let the rest of the view appear sooner. See
[Streaming and Suspense](./streaming.md).

## Where does the next value come from?

The loader runs on a direct visit and again when you navigate to a new URL that matches the route.
Even a layout that stays mounted can receive fresh data. To request an update without navigating,
call [`useRevalidate`](./revalidation.md#add-a-refresh-button).

### Calling an action

To change data, [declare a route action](./actions.md) and call it from an event handler or
[submit a form](./forms-and-validation.md). A successful change normally
[refreshes the current loaders](./revalidation.md).

### Keep edits visible after validation

For invalid submissions,
[preserve selected fields](./forms-and-validation.md#keep-edits-visible-after-validation) so a saved
loader value doesn't replace the user's corrections.
