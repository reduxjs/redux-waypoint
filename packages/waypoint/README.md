# Redux Waypoint 🧭

Redux Waypoint is a Redux-backed routing framework for React in early
development.

Add `waypoint()` from `@reduxjs/waypoint-vite` to the application's Vite plugins to discover pages and layouts in `routes/`. To declare routes explicitly, pass a `defineRoutes(...)` manifest to `waypoint({ routes })`. Applications with their own Redux reducers or middleware can configure them with `defineStore`. The production build runs with `@reduxjs/waypoint-server`.

Use `Link` for anchors and `useNavigate()` for programmatic navigation. Both accept concrete URLs or absolute path templates with inferred parameters.

```tsx
<Link to="/projects/:projectId" params={{ projectId: '42' }}>
  View project
</Link>
```

Call `navigate('/projects/:projectId', { params: { projectId: '42' }, search: { tab: 'activity' }, replace: true })` to replace the current history entry. Push is the default. While a destination is loading, `useNavigation()` exposes its `destination` and `action` (`push`, `replace`, or `traverse`). Once the destination commits, its state returns to `idle`.

Call the function returned by `useRevalidate()` to refresh the current page. It requests the matched routes and their server-reached components again while keeping the current history entry and scroll position. During the request, `useNavigation().action` is `'revalidate'`. The server can refresh slices it previously delivered for this page, including resetting a slice to its reducer default. Slices edited locally since the page arrived keep those edits. Other browser slices keep their values until the server delivers a change for them.

A managed `Error` view can render a retry button when its optional `retry` prop is present. Calling it requests the page again, including the loader that produced the failure. If a browser selection is still waiting on a refreshed loader field, its previous content stays visible until that field settles. A rejection reaches the managed Error view, which can belong to an enclosing layout. A server-only Error view renders on the server, so only client-capable Error views receive the browser callback.

A relative destination starts at the route that renders the link or calls the hook. In a persistent `/projects` layout, `./settings` always links to `/projects/settings`, even while the layout displays `/projects/42`. Each leading `..` climbs one path-contributing route. Layouts and indexes that share a URL add no level. Query-only and fragment-only destinations refer to the full current URL.

## Route inputs

A route, layout, or index can export `params` and `search` schemas implementing Standard Schema V1. Use `LoaderArgs<Module>`, `SelectArgs<Module>`, `RouteProps<Module>`, `PendingProps<Module>`, or `ErrorProps<Module>` with `type Module = typeof import('./index')` to infer their outputs.

Each matched file validates the full decoded path captures and query independently, once per request. A parent's defaults and transforms apply to its own module. An inherited Error receives the inputs of the module that exports it. Schema-free inputs are dictionaries with no prototype. A missing query key is absent, a bare key or empty value is `''`, and a repeated key becomes an array in URL order. Form decoding treats `+` as a space and decodes percent escapes once.

The server waits for all matched input schemas before starting loaders, including asynchronous validators. Schema issues or malformed query encoding produce a generic **400 Bad Request** before any loader runs. A validator that throws is an internal error. HEAD returns the corresponding status without a body. An invalid Flight navigation falls back to the destination's error document.

Selectors and components receive the server's parsed values during rendering, hydration, and navigation. Return Flight-supported values from transforms used by client-capable modules. Route identity and relative links still use the original pathname.

## RTK Query

Waypoint delivers the RTK Query cache entries that server loaders produce, so selectors and ordinary query hooks in the browser can reuse them. It requires `@reduxjs/toolkit` 2.16 or later. Add each API's reducer and middleware to `defineStore` as usual, and list the API in `apis`. Waypoint uses the API object to apply delivered entries in the browser.

```ts
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { defineStore } from '@reduxjs/waypoint'

type ProjectSummary = { id: string; openTasks: number }

export const projectsApi = createApi({
  reducerPath: 'projectsApi',
  baseQuery: fetchBaseQuery({ baseUrl: 'https://projects.example.com' }),
  endpoints: (build) => ({
    getProjectSummary: build.query<ProjectSummary, string>({
      query: (id) => `/projects/${encodeURIComponent(id)}/summary`,
      transformErrorResponse: ({ status }) => ({ status }),
    }),
  }),
})

export const { useGetProjectSummaryQuery } = projectsApi

const createStore = defineStore({
  reducer: { [projectsApi.reducerPath]: projectsApi.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(projectsApi.middleware),
  apis: [projectsApi],
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>
```

Endpoints that loaders use must exist on the browser's API when their entries arrive, so define or inject them in a module that the store module imports. Waypoint skips a result whose endpoint the browser API lacks and reports it with `console.error`.

In development, Vite finds the store's dependencies only when the first page loads them, because Waypoint generates the browser entry. Prebundling `@reduxjs/toolkit/query/react` at that point reloads the page. To prebundle it when the dev server starts, add it to `environments.client.optimizeDeps.include` in the Vite config.

A route or component loader dispatches `initiate` and returns a field with a promise that settles when the request does. The result itself reaches the browser once, through the cache. Validate route params in the loader and return the query argument as a field. The selector calls `read()` on the promise and then selects from the cache entry. Return only the fields the view needs. Each call to `select(arg)` creates a new selector, so returning the whole query result causes extra renders.

```tsx
import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { projectsApi, useGetProjectSummaryQuery } from '../store'

type Module = typeof import('./summary')

export function loader({ params, store }: LoaderArgs<Module, AppStore>) {
  const id = params.id
  if (!id) throw new Error('Expected a project ID')

  const request = store.dispatch(projectsApi.endpoints.getProjectSummary.initiate(id))
  return { id, summaryLoaded: request.then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summaryLoaded)
  const summary = projectsApi.endpoints.getProjectSummary.select(loaderData.id)(state)

  return { projectId: loaderData.id, openTasks: summary.data?.openTasks }
}

export default function Summary({ data }: RouteProps<Module>) {
  const { isFetching, refetch } = useGetProjectSummaryQuery(data.projectId)

  if (data.openTasks === undefined) return <p>Summary unavailable</p>

  return (
    <button disabled={isFetching} onClick={refetch}>
      {data.openTasks} open tasks
    </button>
  )
}
```

Loaders in one request that initiate an endpoint with equivalent arguments share one upstream request when it succeeds. If the API sets `refetchOnMountOrArgChange`, later `initiate` calls can fetch again, so loaders for that API should pass `initiate(arg, { forceRefetch: false })`.

Because the selector waits for the request, the browser has the entry before the view renders, and a hook with the same argument reuses a delivered result without a request. A hook in a view that doesn't wait for the request, such as a layout, can make one browser request before the result arrives, and the delivered result then replaces its value. Delivered results stay cached while their page is shown, even when no hook subscribes to them. After the next page commits, the API's `keepUnusedDataFor` applies. Navigation and revalidation leave other cached entries alone.

A delivered result replaces the browser's value for its key. That includes the result of a browser request that was already running and any edit made with `updateQueryData`, `upsertQueryData`, or `patchQueryData` before the result arrived. If a running browser request fails after the result arrives, the entry has its error next to the delivered data until the next request, and a `refetch()` made while the request runs joins it instead of starting another. A request the browser starts afterward replaces the delivered value. Reconcile optimistic edits through tag invalidation or `refetch()`. A delivered failure leaves a running browser request alone and keeps any data the browser already has, as RTK Query does after a failed refetch.

Query errors are selectable data. The `initiate()` promise never rejects, so the selector can read `isError` and `error`. Waypoint delivers failures too, so a document hydrates with the selection the server rendered. After hydration, a hook retries a delivered failure once if it has no data, as RTK Query does for any such failed entry. The entry is pending during the retry, so the sample checks for data rather than `isError`. To use the managed Error view instead, return `request.unwrap().then(() => {})` as the `summaryLoaded` field. The field then rejects, and the Error view can offer `retry`.

A rejected entry's `error` reaches the browser like any other Redux state. That includes the upstream response body in `fetchBaseQuery` errors and the `stack` of an error that a `baseQuery` or `queryFn` throws. Reduce errors to safe fields with `transformErrorResponse`, as the store above does. It runs only for errors that a `query` endpoint's `baseQuery` returns. A `baseQuery` that can throw should catch the error and return `{ error }` with safe fields, and a `queryFn` should catch its own errors and return only safe fields in `{ error }`. Query arguments reach the browser too, so keep credentials out of them and out of Redux state.

Each server request has its own cache, separate from other requests and users. When the response ends, Waypoint resets each API. That releases loader subscriptions and aborts upstream requests that are still running. The reset resolves each pending `initiate()` promise with an `AbortError` result instead of rejecting it, so code chained with `.then()` keeps running, and a request it starts afterward is neither released nor aborted. A loader that starts a request after another one settles should chain on `unwrap()`, which rejects with the `AbortError`, or return early once `request.signal.aborted` is true.
