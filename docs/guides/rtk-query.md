---
title: RTK Query
description: >-
  Load RTK Query data on the server, reuse the cache in the browser, and invalidate cached results
  after a Redux Waypoint action.
---

RTK Query is Redux Toolkit's data fetching and caching library. Start a query in a loader when you
want its data in the first render. A React hook can then reuse the same cache entry and keep it up
to date in the browser.

## Define a query both environments can run

Suppose your app has an [API route](./api-routes.md) at `/projects/:id/tasks`. Use `apiRouteQuery`
to call it directly on the server and fetch the same URL in the browser.

```ts title="tasks-api.ts" group="query"
import { createApi } from '@reduxjs/toolkit/query/react'
import { apiRouteQuery } from '@reduxjs/waypoint/query'

type Task = { id: string; title: string }

export const tasksApi = createApi({
  reducerPath: 'tasksApi',
  baseQuery: apiRouteQuery({ baseUrl: '/projects' }),
  tagTypes: ['Tasks'],
  endpoints: (build) => ({
    list: build.query<Task[], string>({
      query: (project) => encodeURIComponent(project) + '/tasks',
      providesTags: (_result, _error, project) => [{ type: 'Tasks', id: project }],
    }),
  }),
})
```

`build.query<Task[], string>` describes a list result and a string argument. The tag labels the list
so a later change can invalidate just that project's tasks.

The prefix is optional. You can use `apiRouteQuery()` with a path like `/reports/summary`, or
`apiRouteQuery({ baseUrl: '/api' })` if your API routes share that prefix. Return a string or a
`FetchArgs` object from `query`, for example `{ url: '/tasks', params: { page: 2 } }`. Waypoint uses
RTK Query's `fetchBaseQuery` for headers, query parameters, response parsing and status checks. It
supplies the `fetchFn`. For a separate service, use `fetchBaseQuery` directly with the service's
absolute URL.

## Register the API

Export a [store factory](./redux.md) from `store.ts` at the Vite root and include the API in `apis`.
You can keep existing reducers alongside it.

```ts title="store.ts" group="query"
import { defineStore } from '@reduxjs/waypoint'
import { tasksApi } from './tasks-api'

const createStore = defineStore({ apis: [tasksApi] })

export default createStore

export type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>
```

Waypoint installs the API reducer at `tasksApi.reducerPath` and adds its Redux middleware. Give each
registered API its own reducer path. Registering also tells Waypoint which query results to transfer
to the browser.

## Load on the server

In a page route like `projects/:id`, dispatch the endpoint's `initiate` call to the request store.
Wait for the query to finish so its result is available when the page renders.

```tsx title="tasks.tsx" group="query" route
import type { AppStore } from './store'
import { tasksApi } from './tasks-api'

export async function loader({ store, params }: Route.LoaderArgs<AppStore>) {
  const project = params.id
  if (!project) throw new Response('Missing project', { status: 400 })

  await store.dispatch(tasksApi.endpoints.list.initiate(project)).unwrap()
  return { project }
}
```

`unwrap()` rejects on a query error, allowing the route's [error view](./pending-and-errors.md) to
handle the failure. To handle a known HTTP status yourself, await the dispatch without `unwrap()`
and inspect its `error`. Never return the dispatch handle as a loader field. It includes controls
that belong on the server.

## What happens on a local request?

Waypoint resolves relative URLs against the originating request. Each matching API request gets a
fresh context and store. Application middleware and all matched route middleware run again,
including permission checks. Only the API loader runs. The calling store caches the query result.

- Waypoint copies only `Cookie` and `Authorization` from the caller to a same-origin request.
  Explicit query headers take precedence. Set `credentials: 'omit'` to skip both inherited headers.
  A local response's `Set-Cookie` stays on that response. Set cookies on the page or action response
  if the browser should receive them.
- A missing route or a page URL returns a 404 with an empty body. Redirects return their original
  status. The server never follows them or falls back to HTTP. External destinations and calls back
  into a route already in the call chain return `FETCH_ERROR`, even with different parameters.
- Aborting the originating request or the query cancels the local request. RTK Query reads the
  complete response, so use finite bodies. The server rejects `text/event-stream` and defaults to a
  30-second timeout. Set `timeout` in milliseconds on the base query or endpoint to change it.
- The server needs the request store's default thunk extra argument. A store without request
  context, including one that replaces the extra argument with a custom object, gets `FETCH_ERROR`.
  Keep the default and put request-specific values in
  [request context](./server.md#share-a-value-for-one-request).

## Reuse the browser cache

Add the view to the same route module, reusing the `tasksApi` import. Pass the exact argument the
loader used.

```tsx group="query" title="tasks.tsx" append
export default function Tasks({ data }: Route.Props) {
  const { currentData, isFetching, refetch } = tasksApi.useListQuery(data.project)

  return (
    <>
      <button disabled={isFetching} onClick={() => refetch()}>
        Refresh tasks
      </button>
      <ul>
        {currentData?.map((task) => (
          <li key={task.id}>{task.title}</li>
        ))}
      </ul>
    </>
  )
}
```

Waypoint delivers settled query entries individually. The endpoint and serialized argument identify
the entry. By default the hook finds the successful result without another fetch on mount. Changing
the argument selects a different entry. Clicking **Refresh tasks** calls the API from the browser
without reloading the route. The browser uses ordinary same-origin fetches and rejects redirects.

## Read the cache from a selector

If you need a count or filtered list, derive it from the cache in `select`. This alternative route
also lets the layout [stream](./streaming.md) while the query runs.

```tsx group="query" title="task-count.tsx" route
import type { AppState, AppStore } from './store'
import { tasksApi } from './tasks-api'

export function loader({ store, params }: Route.LoaderArgs<AppStore>) {
  const project = params.id
  if (!project) throw new Response('Missing project', { status: 400 })

  const lookup = store.dispatch(tasksApi.endpoints.list.initiate(project))
  return { project, loaded: lookup.unwrap().then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: Route.SelectArgs) {
  read(loaderData.loaded)
  const entry = tasksApi.endpoints.list.select(loaderData.project)(state)
  return { count: entry.data?.length }
}

export default function TaskCount({ data }: Route.Props) {
  return <p>Tasks: {data.count ?? 'Unavailable'}</p>
}
```

`loaded` is a promise that resolves when the query succeeds. The tasks themselves travel in the
cache entry, so you don't need a second copy in `loaderData`. Calling `read` waits for that entry.
The endpoint selector reads the cache without starting a request.

## How long does the result stay in the cache?

`TaskCount` doesn't need a query hook to keep the tasks available. The selector reads the cache
without subscribing. While the page is displayed, Waypoint keeps one subscription per cache entry
with server-loaded data. Even if another component using `useListQuery` unmounts, the count can
still read the tasks.

When you navigate, Waypoint keeps its subscriptions for results the next page receives again and
releases the rest. A mounted query hook can still keep an entry in use. Once the last subscriber
leaves, RTK Query waits for `keepUnusedDataFor` (60 seconds by default) before removing the entry. A
new subscription during that time keeps the entry available.

## Invalidate after a route action

A Waypoint action runs on the server in a separate store. To update a subscribed list in the
browser, dispatch `invalidateTags` there after a successful change. For example, pass `actions.add`
and the project ID to this form.

```tsx group="query" title="AddTask.tsx"
import { Form, type ActionCall } from '@reduxjs/waypoint'
import { useDispatch } from 'react-redux'
import { tasksApi } from './tasks-api'

type Props = { add: ActionCall<{ title: string }, void>; project: string }

export function AddTask({ add, project }: Props) {
  const dispatch = useDispatch()

  return (
    <Form
      action={add}
      onResult={(result) => {
        if (result.status === 'success') {
          dispatch(tasksApi.util.invalidateTags([{ type: 'Tasks', id: project }]))
        }
      }}
    >
      <input name="title" aria-label="Task title" />
      <button>Add task</button>
    </Form>
  )
}
```

RTK Query refetches subscribed entries with that tag. Set `revalidate: false` on the action if this
covers all the data that changed. Otherwise, keep the default [page revalidation](./revalidation.md)
and let loaders refresh the data. A native form submission loads a fresh page without running
`onResult`.

## Keep request credentials on the server

In a query's `queryFn` or base query, `requestContext(api)` reads the current request context from
the default thunk extra argument. It returns `undefined` in the browser. For example, middleware
could set a shared key to a verified token or `null`.

```ts
import { createContextKey, requestContext } from '@reduxjs/waypoint'

export const token = createContextKey<string | null>('access token')

export function requestHeaders(api: { extra: unknown }) {
  const headers = new Headers()
  const value = requestContext(api)?.get(token)
  if (value) headers.set('Authorization', 'Bearer ' + value)
  return headers
}
```

Use that header only for your trusted service. Provide a browser authentication path for refetches.
Keep credentials out of query arguments, results, and returned error details. These can travel to
the browser. Supplying your own thunk extra argument replaces Waypoint's default context.

## Try the activity feed

The [activity feed](../../examples/activity-feed/routes/activity.tsx) loads the first page of
updates and their authors with [one API definition](../../examples/activity-feed/feed-api.ts). Open
a project and watch the browser's Network panel. Both results arrive with the document. Choose
**Load older activity** to see a request for page 1. It reuses the authors already in the cache.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template activity-feed
```
