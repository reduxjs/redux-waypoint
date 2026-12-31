---
title: API Routes
description: >-
  Serve JSON, feeds, and downloads from a Redux Waypoint loader. Set HTTP status and headers,
  protect routes with middleware, and fetch the result.
---

Use an API route when a caller needs a URL it can request directly. The loader runs on the server
and its result becomes the HTTP response. Waypoint skips React rendering entirely.

## Return JSON from a loader

Add a route to your app's [route configuration](./routing.md). For example, give each project a URL
for its list of tasks.

```ts title="routes.ts"
import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([route('projects/:projectId/tasks', './routes/tasks.api.ts')])
```

Export a `loader` and leave out the default component. Suppose your `listTasks` function returns an
array of tasks or `null` for an unknown project.

<!-- typecheck
```ts title="tasks.server.ts" group="tasks"
export declare function listTasks(projectId: string): Promise<{ id: string; title: string }[] | null>
```
-->

```ts title="routes/tasks.api.ts" group="tasks" route
import { response } from '@reduxjs/waypoint'
import { listTasks } from '../tasks.server'

export async function loader({ params }: Route.LoaderArgs) {
  const tasks = params.projectId && (await listTasks(params.projectId))
  if (!tasks) return response({ message: 'Unknown project' }, { status: 'not_found' })

  return tasks
}
```

Visit `/projects/atlas/tasks`. The loader receives `'atlas'` in `params.projectId`, and the browser
gets a JSON array with `Content-Type: application/json`. The loader also receives `search`,
`request`, `context`, and `store`, just like a [page loader](./data.md#what-does-a-loader-receive).

Waypoint awaits your loader and passes its result to `Response.json()`. Objects, arrays, strings,
numbers, booleans, and `null` all work. **Return fully resolved, JSON-serializable data.** API
routes don't support [deferred data](./streaming.md). Await promises before putting their results in
an object or array. If the loader or serialization throws an unexpected error, Waypoint
[reports it on the server](./server.md#report-server-errors) and sends a generic 500 response.

## Choose a filename and URL

In `routes.ts`, a module with a loader and no default export defines an API route. You can name the
file `tasks.ts` or use `tasks.api.ts` to make its purpose clear. A `.api.ts` or `.api.js` file
always declares an API route. It must export a loader and can't export a default component.

With [file-based routing](./file-based-routing.md), the `.api.ts` or `.api.js` suffix is required.
For the same URL as above, put the loader in `routes/projects/[projectId]/tasks.api.ts`. The usual
rules for index routes, dynamic segments, and splats apply. You can use any URL prefix.

An API route can have parents but can't have children. It supports an optional `middleware` export.
Leave `select`, `actions`, `Pending`, and `ErrorBoundary` in page modules. The entire API module
runs on the server. In browser code, use `import type` for any types you share with it.

## Set a status, headers, or cookies

Return [`response()`](./responses-and-redirects.md) with a plain object and response options. For
example, clear an obsolete [cookie](./cookies.md) when a caller requests a retired resource.

```ts title="legacy.api.ts" route
import { createCookie, response } from '@reduxjs/waypoint'

const legacy = createCookie('legacy')

export function loader() {
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  legacy.clear(headers)

  return response({ message: 'This resource is no longer available' }, { status: 'gone', headers })
}
```

The response has HTTP status 410, a JSON body, and both the `Cache-Control` and `Set-Cookie`
headers. You can use numeric statuses too. For an array or primitive with custom headers, return
`Response.json(items, { headers })` directly.

## Serve a feed or download

Return or throw a native `Response` to choose the body and content type yourself. Here
`generateFeed` produces an RSS document as a string.

<!-- typecheck
```ts title="posts.server.ts" group="rss"
export declare function generateFeed(): Promise<string>
```
-->

```ts title="feed.api.ts" group="rss" route
import { generateFeed } from './posts.server'

export async function loader() {
  return new Response(await generateFeed(), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  })
}
```

A native response also works for redirects, binary files, and streams. Use an ordinary anchor such
as `<a href="/feed">RSS feed</a>` for resources and downloads so the browser handles the response
directly.

## Protect several routes with middleware

Nest API routes under a layout to share an [authentication check](./authentication.md). For example,
the following routes share the reports page's middleware.

```ts title="routes.ts"
import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('reports', './reports.tsx', [
    route('summary', './summary.api.ts'),
    route('export', './export.api.ts'),
  ]),
])
```

Add this export to `reports.tsx`. Your `canReadReports` function verifies the session and checks the
user's access.

<!-- typecheck
```ts title="auth.server.ts" group="reports"
export declare function canReadReports(request: Request): Promise<boolean>
```
-->

```tsx title="reports.tsx" group="reports" route
import { canReadReports } from './auth.server'

export const middleware: Route.Middleware[] = [
  async ({ request }) => {
    if (!(await canReadReports(request))) {
      return Response.json({ message: 'Access denied' }, { status: 403 })
    }
  },
]
```

For `/reports/summary`, Waypoint runs application middleware, then the reports middleware, then any
middleware on the summary route. A denial ends the request before the loader runs. If access is
allowed, only the summary loader runs. Put values that it needs in
[request context](./server.md#share-a-value-for-one-request) in middleware. The parent page's loader
and selector never run for this request.

## Call an API route

In the browser, use `fetch` with the route's URL. Check the status before reading the data.

```ts
const reply = await fetch('/projects/atlas/tasks')
if (!reply.ok) throw new Error(`Could not load tasks (${reply.status})`)

const tasks = await reply.json()
```

To share a query between a loader and a React hook, use
[`apiRouteQuery()`](./rtk-query.md#define-a-query-both-environments-can-run) from
`@reduxjs/waypoint/query`. The server runs the API route and its middleware in a separate request
without making an HTTP call. The browser can reuse the result and fetch more data, as in the
[activity feed](../../examples/activity-feed/feed-api.ts).

API routes accept GET and HEAD. HEAD runs the loader and sends the same status and headers without a
body. Other methods receive 405 Method Not Allowed.

If only the page needs the data, call your server function in the [page loader](./data.md). Use an
[action](./actions.md) for changes and [application middleware](./server.md) for work that applies
to every request.
