---
title: Pending States and Error Boundaries
description: >-
  Show a loading view or handle a failure close to the affected route or managed component with
  Pending and ErrorBoundary.
---

Export `Pending` or `ErrorBoundary` from a route or managed component to give it a loading or
failure view. Put the fallback close to the part of the page that can wait or fail independently.

## While a component loads

For a route at `/reports/:id`, you can name the report before its data arrives.

```tsx
import type { PendingProps } from '@reduxjs/waypoint'

export function Pending({ params }: PendingProps) {
  return <p role="status">Loading report {params.id}…</p>
}
```

Waypoint supplies `params` and `search`. You don't have `data` or `loaderData` yet. The fallback can
appear while Waypoint resolves a promise returned as a loader field or waits for a selector. If the
result is ready, React can show the view immediately.

**Why isn't my loading message appearing?** Waypoint waits for the route loader itself to return
before it starts the page response. If you `await` everything inside the loader, there's nothing
left for the view to wait for. To let the page start sooner, return a
[promise as a field](./streaming.md). For feedback while the browser waits for a new page, read
[`useNavigation()`](./navigation.md#show-a-navigation-indicator) in a layout that's already visible.

## Handle a failed load

Add an error view in the same file. Offer a retry only when Waypoint supplies one.

```tsx
import type { ErrorBoundaryProps } from '@reduxjs/waypoint'

export function ErrorBoundary({ params, error, retry }: ErrorBoundaryProps) {
  return (
    <section role="alert">
      <h2>Report {params.id} is unavailable</h2>
      <p>{error.message}</p>
      {retry && <button onClick={retry}>Try again</button>}
    </section>
  )
}
```

A thrown loader error or a failed selection can show this view. `error.message` is a generic
Waypoint message. Use [`reportError`](./server.md#report-server-errors) on the server to investigate
the original error. For an expected outcome like a missing record, you can instead
[return data with a 404 status](./responses-and-redirects.md) and render your usual view.

A route without its own error view can use the nearest enclosing route's `ErrorBoundary`. A failure
near the top of the tree can replace a whole group of pages. Give a child its own boundary to keep
the layout visible. Without a route boundary Waypoint can only show a generic server error. Once
streaming starts, a late failure can't change the HTTP status already sent.

## Let one component fail independently

For a managed component, include the caller inputs in the fallback types. The fields arrive as
individual props, just as they do in the default view.

```tsx
import type { ErrorBoundaryProps, PendingProps } from '@reduxjs/waypoint'

type Inputs = { city: string }

export function Pending({ city }: PendingProps<Inputs>) {
  return <p role="status">Checking the forecast for {city}…</p>
}

export function ErrorBoundary({ city, retry }: ErrorBoundaryProps<Inputs>) {
  return (
    <p role="alert">
      Forecast unavailable for {city}.{retry && <button onClick={retry}>Retry</button>}
    </p>
  )
}
```

Each forecast gets its own fallback. Without a local `Pending`, loading can suspend the nearest
enclosing Suspense boundary. A managed component has a default error message if you omit
`ErrorBoundary`.

## What does retry repeat?

Waypoint can offer a client view a retry when it knows which loader produced the failed data. A
selector that throws on its own may have no loader to retry. A server-only fallback can't receive an
interactive retry callback.

- If the failure came from the page, retry requests fresh page data. This includes a child selector
  reading a failed promise from a parent loader.
- For a [component requested independently](./components.md), retry replaces the failed request.
  Instances sharing that request receive the new result together.

An action failure goes to the [action caller](./actions.md). Show that feedback beside the control
that submitted the change. Retrying a read won't repeat the mutation.
