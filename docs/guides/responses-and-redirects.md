---
title: Responses and Redirects
description: >-
  Return an HTTP status with page data, redirect the browser, or send a response directly from a
  Redux Waypoint route loader.
---

A route loader can render a page with a particular HTTP status, send the browser elsewhere, or
answer the request directly. Choose based on whether you want the route's React view to render.

## Render a page with a status

Return `response(data, options)` from the loader. For example, point a `*` route at this module to
render a missing page inside your existing layout.

```tsx title="missing.tsx"
import { response, type LoaderArgs, type RouteProps } from '@reduxjs/waypoint'

export function loader({ request }: LoaderArgs) {
  return response(
    { path: new URL(request.url).pathname },
    { status: 'not_found', headers: { 'Cache-Control': 'no-store' } },
  )
}

export default function Missing({ data }: RouteProps<typeof import('./missing')>) {
  return <h1>No page at {data.path}</h1>
}
```

A direct visit receives HTTP 404. You can use `404` in place of `'not_found'`. The view gets the
record, with the usual [loader inference and promise handling](./data.md). Return this value.
Throwing it causes a loader failure.

## Combine headers from nested routes

Include only the options you need. A layout can set a default cache policy for its children.

```ts
import { response } from '@reduxjs/waypoint'

export function loader() {
  return response({}, { headers: { 'Cache-Control': 'private, max-age=60', Vary: 'Cookie' } })
}
```

For a rendered page, the deepest specified status wins. Headers merge from parent to child. A deeper
value replaces an earlier one with the same name, with two exceptions. `Vary` keeps every value and
[`Set-Cookie`](./cookies.md) fields accumulate separately.

Waypoint owns body headers such as `Content-Type` and `Content-Length`. Specifying them in
`response` fails the loader. Choose a status that permits a full page body. For an empty 204 or a
redirect, return a native response. [Middleware](./server.md) can modify the outgoing headers after
`await next()`. A HEAD request runs the loaders and sends status and headers without rendering.

## Redirect to another route

```ts
import { redirect, type LoaderArgs } from '@reduxjs/waypoint'

export function loader({ params }: LoaderArgs) {
  if (!params.id) return redirect('/projects')

  return redirect('/projects/:id', {
    params: { id: params.id },
    search: { tab: 'activity' },
    status: 301,
  })
}
```

`redirect` creates a Fetch `Response`. Return or throw it from route middleware, a route loader, or
an action. It takes an internal path starting with a single slash, with the same template and search
options as [`Link`](./navigation.md). It defaults to 303, useful after a POST so the browser follows
with GET. Use permanent redirects like 301 for a moved GET page.

The headers are writable, so you can
[set a cookie on the redirect](./cookies.md#set-cookies-in-actions-and-redirects). For an external
destination use a native response such as `Response.redirect('https://example.org/help', 302)`.

## Send your own response body

A native `Response` bypasses page rendering. A route can serve a text download, for example.

```tsx title="download.tsx"
export function loader() {
  return new Response('Ready', {
    headers: {
      'Content-Type': 'text/plain',
      'Content-Disposition': 'attachment; filename="status.txt"',
    },
  })
}

export default function Download() {
  return null
}
```

If multiple matched loaders answer directly, the outermost answer wins regardless of completion
order. It also receives cookies set by routes above it. On client navigation, Waypoint follows
same-origin redirects. Other native responses can cause a document request that runs loaders again.
Use a normal download link when you expect a file.

## What can an action return?

Return ordinary data for a typed success. In an action, `response` is reserved for
[validation issues](./forms-and-validation.md) with status 422 and no extra headers. A native
response can answer a form POST directly. A hydrated call receiving a successful native response
can't read a typed result, so it rejects and Waypoint schedules revalidation.
