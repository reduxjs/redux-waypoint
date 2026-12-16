---
title: Streaming and Suspense
description: >-
  Stream a Redux Waypoint page while slower data loads. Choose what to await in a selector and what
  to reveal later with React Suspense.
---

Streaming lets part of a page appear while slower data is on the way. Choose where to wait by
deciding which promises to await in the loader, which fields to include in `data`, and where to put
a Suspense boundary.

## Start the page before a request finishes

These are two ways to add a loader to an existing route. Both call the same application function.
The first waits for the activity list before it returns.

<!-- typecheck
```ts title="activity.server.ts" group="activity"
export declare function listActivity(): Promise<{ id: string; text: string }[]>
```
-->

```ts group="activity" title="blocking.ts"
import { listActivity } from './activity.server'

export async function loader() {
  return { activity: await listActivity() }
}
```

Before rendering a page, Waypoint waits for **every matched route loader to return** so it can apply
status codes and headers. Even a route with a `Pending` view can't start the response during that
`await`. To let other parts of the page render sooner, return the promise in a field.

```tsx group="activity" title="recent.tsx"
import { listActivity } from './activity.server'

export function loader() {
  return { activity: listActivity() }
}

export function Pending() {
  return <p role="status">Loading activity…</p>
}
```

Without a selector, the route waits for the list before rendering its default view. The surrounding
layout can appear with `Pending` in the route's place. `data.activity` will be the array and
`loaderData.activity` will still be the original promise.

## Wait for one field in a selector

A selector can choose which values the whole view needs. Here `read` waits for the activity so the
selector can compute its length. Add this function to the route module.

```ts group="activity"
import type { SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./recent')

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { count: read(loaderData.activity).length }
}
```

The view receives `data.count` as a number. Keep `select` synchronous. Waypoint can run it again
when the promise settles. Read the original promise instead of creating a new one on each run.
Returning the promise directly as a field of `data` also makes the view wait for it.

## Let only part of the view wait

To show a heading immediately, **leave the promise out of the selector result**. Read it in a child
with React's `use`. Here's the whole route with the smaller boundary.

```tsx group="activity" title="feed.tsx"
import type { RouteProps } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'
import { listActivity } from './activity.server'

type Module = typeof import('./feed')

export function loader() {
  return { activity: listActivity() }
}

export function select() {
  return {}
}

export default function Feed({ loaderData }: RouteProps<Module>) {
  return (
    <section>
      <h1>Recent updates</h1>
      <Suspense fallback={<p>Loading activity…</p>}>
        <Activity items={loaderData.activity} />
      </Suspense>
    </section>
  )
}

function Activity({ items }: { items: ReturnType<typeof listActivity> }) {
  return (
    <ul>
      {use(items).map((item) => (
        <li key={item.id}>{item.text}</li>
      ))}
    </ul>
  )
}
```

Calling `use` in `Feed` itself would suspend before React reaches the boundary inside it. A
rejection needs an [error boundary](./pending-and-errors.md). Suspense handles waiting.

Streaming HTML uses scripts to reveal late content. For a page that must show all its content
without JavaScript, request [complete HTML](./document-rendering.md). Decide on a status or redirect
inside the loader before returning deferred fields.
