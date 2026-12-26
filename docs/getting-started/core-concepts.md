---
title: Core Concepts
description: >-
  Learn how routes, layouts, loaders, selectors, and actions work together to render a React page
  and keep its data up to date.
sidebar:
  order: 4
---

| Concept                                       | What it does                                        |
| --------------------------------------------- | --------------------------------------------------- |
| [Route](#routes-and-matches)                  | Pairs a URL pattern with the file that handles it.  |
| [API route](../guides/api-routes.md)          | Serves JSON or a file directly from a loader.       |
| [Layout](#nested-routes-and-layouts)          | Shares part of the UI across pages.                 |
| [Navigation](#navigation)                     | Takes you to another URL.                           |
| [Loader](#loaders-and-selectors)              | Reads data on the server for a page or component.   |
| [Selector](#loaders-and-selectors)            | Chooses what the component sees in its `data` prop. |
| [Action](#actions-and-forms)                  | Makes a change on the server.                       |
| [Revalidation](#revalidation)                 | Asks for fresh data for the current page.           |
| [Managed component](#managed-components)      | Loads its own data using props from its parent.     |
| [Streaming](#streaming)                       | Lets parts of a page appear as their data arrives.  |
| [Middleware](#middleware-and-request-context) | Checks a request or changes the response.           |
| [Redux store](#redux-and-rtk-query)           | Keeps application state available across pages.     |

## Routes and matches

A **route** pairs a path pattern with a [route module](#route-modules). Waypoint compares the path
in the URL with the patterns in your route configuration. A **match** identifies the route and gives
you the values captured from the path in `params`.

Each part of a path between slashes is a **segment**.

- A **static segment** matches a literal value. In `/books/:id`, the first segment must be `books`.
- A **dynamic segment** starts with `:` and captures one segment as a string. Matching `/books/42`
  against `/books/:id` gives you `params.id` with the value `'42'`.
- A **splat** (`*`) captures the rest of the path. It must come last. Matching
  `/files/photos/lake.jpg` against `/files/*` gives you `'photos/lake.jpg'` in `params['*']`.

When several patterns match, Waypoint compares them from left to right. A static segment takes
priority over a dynamic segment, and a dynamic segment takes priority over a splat. For the path
`/books/new`, the pattern `/books/new` wins over `/books/:id`.

**Search parameters** are the `key=value` pairs in a URL's query string. The query string starts
with `?` and uses `&` to separate pairs. Waypoint decodes the keys and values into the `search`
object.

For the URL `/items?page=2&tag=red&tag=blue&q=`, Waypoint gives you these values.

- `search.page` is `'2'`. Even numeric values come through as strings.
- `search.tag` is `['red', 'blue']`. Repeating a key gives you an array in URL order.
- `search.q` is `''` because the key is present with an empty value.
- `search.sort` is `undefined` because the key is missing.

Your app
[validates search parameters and supplies defaults](../guides/parameters.md#handle-repeated-and-missing-values).

### Nested routes and layouts

A **nested route** is a child of another route. Its path is relative to its parent's path. When the
child page matches, Waypoint renders both components and passes the child to the parent as the
`children` prop.

```ts title="routes.ts"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('projects/:projectId', './project.tsx', [
    index('./overview.tsx'), // /projects/42
    route('tasks', './tasks.tsx'), // /projects/42/tasks
  ]),
])
```

- `route` adds a path to the parent's URL. Here `'tasks'` extends `/projects/:projectId` to
  `/projects/:projectId/tasks`.
- `index` defines the **index route**, the child that renders at the parent's own URL. At
  `/projects/42`, `children` is the overview.
- A **layout** is a parent component that renders shared UI around `{children}`. The project route
  acts as a layout for both children. Use the `layout` helper to add a parent without adding a path
  segment.

With **config-based routing**, you define the route tree with `defineRoutes`. By default, the
`waypoint()` Vite plugin reads the named `routes` export from `routes.ts` or `routes.js` at the
project root. If neither file exists, Waypoint uses
[file-based routing](../guides/file-based-routing.md) to discover routes in `routes/`.

### Route modules

A **route module** is the file that handles a route. For a page or layout, its default export is the
React component Waypoint renders. The following named exports are optional.

- [`middleware`](#middleware-and-request-context) runs on the server before the route's loaders or
  actions.
- [`loader`](#loaders-and-selectors) reads data on the server.
- [`select`](#loaders-and-selectors) derives the component's `data` prop.
- [`actions`](#actions-and-forms) defines the server operations the component can call.
- [`Pending` and `ErrorBoundary`](#pending-states-and-errors) provide fallback views for loading and
  errors.

Waypoint's Vite plugin keeps loaders and action handlers on the server, even when you define them in
the same file as an interactive component. A client component receives the loader's data, including
any fields it leaves out of the JSX. Only return fields you're willing to send to the browser.

An [**API route**](../guides/api-routes.md) exports a loader and no default component. Waypoint runs
the matched middleware, calls just that loader, and sends its result directly to the caller.

## Navigation

**Navigation** changes which URL the browser displays. A [`Link`](../guides/navigation.md) renders
an HTML anchor. Its `to` prop specifies the destination. For a path pattern, `params` supplies the
dynamic segments and `search` sets the query string.

```tsx
import { Link } from '@reduxjs/waypoint'

const id = '42'
const reviews = (
  <Link to="/books/:id" params={{ id }} search={{ tab: 'reviews' }}>
    Read reviews
  </Link>
)
```

The resulting `href` is `/books/42?tab=reviews`. How the browser loads that URL depends on how you
follow the link.

- **Document navigation** requests a new HTML document from the server. This happens when you open a
  link in a new tab or follow it before React starts.
- **Client-side navigation** updates the existing document. After
  [hydration](#react-server-components), Waypoint can handle a same-tab click, request the
  destination from the server, and update the matched components. Shared layouts can stay mounted.

Waypoint provides two hooks for navigation.

- `useNavigate()` returns a function that starts a navigation. It adds a browser history entry by
  default. Pass `replace: true` to replace the current entry.
- `useNavigation()` reports the state of a navigation or [revalidation](#revalidation). Its `state`
  is `'idle'` or `'loading'`. While loading, `destination` identifies the URL being requested.

## Loaders and selectors

A [**loader**](../guides/data.md) reads data on the server. For a page, Waypoint starts the matched
loaders in parallel and passes their records to the views. A route loader can read `params`,
`search`, the incoming request, [request context](#middleware-and-request-context), and the Redux
store.

<!-- typecheck
```ts group="issues" title="issues.server.ts"
export declare function listIssues(): Promise<{ title: string; assignedToMe: boolean }[]>
```
-->

```tsx group="issues" title="issues.tsx" route
import { listIssues } from './issues.server'

export async function loader() {
  return { issues: await listIssues() }
}
```

A **selector** is an optional, synchronous function that determines which data the component
displays. Waypoint passes `select` the current [Redux state](#redux-and-rtk-query) and an object
containing `loaderData`, `params`, and `search`.

```tsx group="issues" title="issues.tsx" append
type State = { onlyMine: boolean }

export function select(state: State, { loaderData }: Route.SelectArgs) {
  const { issues } = loaderData
  if (!state.onlyMine) return { issues }

  return { issues: issues.filter((issue) => issue.assignedToMe) }
}
```

The component receives two data props.

- `loaderData` contains the original loader result. In this example, `loaderData.issues` always
  contains the full list returned by `listIssues()`.
- `data` comes from the selector. When `state.onlyMine` is `true`, `data.issues` contains only
  entries where `assignedToMe` is `true`. Otherwise it contains the full list.

Changing `onlyMine` in the store runs the selector again without another request. If you omit
`select`, Waypoint uses the loader result for `data`. In either case, Waypoint resolves promises in
the top-level fields of `data` before rendering the component. The original promises remain
available in `loaderData`. See [Streaming](#streaming).

### Ancestor data

An **ancestor** is a route above the current route in the
[matched route tree](#nested-routes-and-layouts). Use the ancestor's data to avoid loading the same
information again in a child route.

- [`useRouteData`](../guides/parent-route-data.md#read-what-the-parent-displays) is a React hook. It
  returns an enclosing client route's `params`, `search`, `loaderData`, and the `data` its component
  is displaying.
- [`routeData`](../guides/parent-route-data.md#derive-the-childs-data-instead) is a function
  available inside a route's `select`. It returns the ancestor's `params`, `search`, and
  `loaderData`. The child selector can derive its own `data` from those values.

Give the parent a name with `export const routeId = 'project'` in its route module. Then call
`useRouteData('project')` or `routeData('project')` in a child. Both calls infer the parent's types
from [the generated declarations](../guides/typescript.md).

## Actions and forms

An **action** is a server operation that a route component can call to change data. Declare each
action with `action()` in the route module's `actions` export. The handler receives the submitted
input as its first argument and the request details, including `params` and `context`, as its
second. Check permissions and validate the input in the handler before making changes.

<!-- typecheck
```ts group="rename" title="projects.server.ts"
import type { ActionArgs } from '@reduxjs/waypoint'

export declare function renameProject(input: { name: string }, args: ActionArgs): Promise<void>
```
-->

```tsx group="rename" title="project.tsx"
import { action } from '@reduxjs/waypoint'
import { renameProject } from './projects.server'

export const actions = {
  rename: action({ handler: renameProject, preserve: ['name'] }),
}
```

A route that declares actions needs a component that can run in the browser. Its `actions` prop
contains a function for each named action. You can
[call an action](../guides/actions.md#calling-an-action) directly, through a hook, or from a form.

- `await actions.rename({ name: 'New name' })` calls the handler on the server. A successful call
  gives you an object with `status: 'success'` and the handler's return value in `data`. Handle
  rejected calls in your code.
- `useAction(actions.rename)` tracks a submission for you. Call `submit` with the same arguments
  you'd pass to the action. The hook exposes `pending` and the latest `result`.
- `<Form action={actions.rename}>` submits named text fields. An input with `name="name"` supplies
  `input.name` to the handler. The form works before React starts and with JavaScript disabled.

For invalid input, return `response({ issues }, { status: 'unprocessable_content' })` from the
handler. This reports a validation failure with HTTP status 422. The `preserve` option names the
fields whose submitted values the form can
[display alongside validation errors](../guides/forms-and-validation.md#keep-edits-visible-after-validation).

A [GET form](../guides/parameters.md#submit-a-search) uses `method="get"` to start a
[navigation](#navigation). Its fields become search parameters in the destination URL.

### Revalidation

[**Revalidation**](../guides/revalidation.md) refreshes the data for the current page without
changing its URL. By default, a successful action triggers revalidation. Waypoint runs the current
page's loaders again, including loaders on parent layouts, and passes the updated data to the
components.

`useRevalidate()` returns a function you can call from an event handler to request a refresh.

```tsx
import { useRevalidate } from '@reduxjs/waypoint'

function RefreshButton() {
  const refresh = useRevalidate()
  return <button onClick={refresh}>Refresh</button>
}
```

Set `revalidate: false` on an action to skip the usual refresh when your app updates the affected
data another way, such as by
[invalidating RTK Query cache entries](../guides/rtk-query.md#invalidate-after-a-route-action).

## Components and rendering

A **route component** is the default export of a [route module](#route-modules). Waypoint renders it
when the route matches. The component can pass its data down to other React components through
props.

### Managed components

A **managed component** can load data independently of the route that renders it. Its loader
receives the caller's props as inputs. For `<ProductCard productId="kettle" />`, the
[component loader](../guides/components.md#which-props-should-i-declare) receives `'kettle'` in
`props.productId`.

By default, the Vite plugin looks for managed components in `components/`. It recognizes a module by
its default component export and at least one of `loader`, `select`, `Pending`, or `ErrorBoundary`.
Declare actions and middleware on the route. See the
[Managed Components guide](../guides/components.md).

### React Server Components

- **Server rendering** produces the HTML for an initial page request. React can render interactive
  components on the server as part of that HTML.
- **Hydration** happens in the browser. React attaches event handlers to the existing HTML so the
  page can respond to user input.
- A [**Server Component**](../guides/react-server-components.md) runs only on the server. Define it
  in a `.server.tsx` file. The browser receives its rendered output and the code for any interactive
  client components it includes.

See how the [article page](../../examples/rsc/routes/articles/[slug]/index.server.tsx) composes
server and client components.

### Streaming

**Streaming** lets the server send parts of a page as their data becomes available. Waypoint waits
for each matched route's loader to return before starting the response. If you `await` a promise
inside a loader, the response waits for it. If you return the promise in a field, Waypoint can
stream its value later.

<!-- typecheck
```ts group="streaming" title="reports.server.ts"
export declare function readSummary(): Promise<{ openTasks: number }>
export declare function readActivity(): Promise<string[]>
```
-->

```tsx group="streaming" title="dashboard.tsx" route
import { readActivity, readSummary } from './reports.server'

export function loader() {
  return { summary: readSummary(), activity: readActivity() }
}

export function select(_state: unknown, { loaderData, read }: Route.SelectArgs) {
  return { summary: read(loaderData.summary) }
}
```

The selector's `read(loaderData.summary)` waits for the summary. Once it resolves, `data.summary`
contains the value. Leaving `activity` out of the selector's result lets the route render while
`loaderData.activity` is still pending.

```tsx group="streaming" title="dashboard.tsx" append
import { Suspense, use } from 'react'

export default function Dashboard({ data, loaderData }: Route.Props) {
  return (
    <section>
      <h2>{data.summary.openTasks} open tasks</h2>
      <Suspense fallback={<p>Loading activity…</p>}>
        <LatestActivity activity={loaderData.activity} />
      </Suspense>
    </section>
  )
}

function LatestActivity({ activity }: { activity: Promise<string[]> }) {
  const [latest] = use(activity)
  return <p>{latest ?? 'No recent activity'}</p>
}
```

React's `use(activity)` reads the promise in `LatestActivity`. While it waits, the nearest
`Suspense` boundary shows its fallback. The heading stays visible because it's outside that
boundary. See the [streaming guide](../guides/streaming.md).

### Pending states and errors

Routes and managed components can export fallback views for loading and errors.

- `Pending` renders in place of the component while it waits for data.
- `ErrorBoundary` renders if the loader or selector fails. Waypoint supplies a message in
  `error.message` and keeps the original server error on the server.

```tsx route
export function ErrorBoundary({ error, retry }: Route.ErrorBoundaryProps) {
  return (
    <div role="alert">
      {error.message}
      {retry && <button onClick={retry}>Try again</button>}
    </div>
  )
}
```

`retry` is optional. Waypoint supplies it when it can identify the loader that produced the failed
data. Check that it's available before rendering a retry control. See
[pending and error views](../guides/pending-and-errors.md#while-a-component-loads).

## Middleware and request context

**Middleware** runs on the server before loaders and actions. Use it to check access before any of
the matched routes start loading data.

- **Application middleware** runs first on every request, even if no route matches.
- **Route middleware** runs for the matched routes in order from parent to child. It can read the
  route's `params` and `search`.

Middleware can return a `Response` to end the request early. Calling `await next()` runs the rest of
the chain and gives you the response so you can modify its headers.

**Request context** shares server-only values during a single request. Create a typed key with
`createContextKey` and set its value in middleware.

<!-- typecheck
```ts group="session" title="session.server.ts"
export declare function findUserId(request: Request): Promise<string | null>
```
-->

```ts group="session" title="middleware.server.ts"
import { createContextKey } from '@reduxjs/waypoint'
import type { RequestMiddleware } from '@reduxjs/waypoint'
import { findUserId } from './session.server'

export const userId = createContextKey<string | null>('user ID')

export const middleware: RequestMiddleware[] = [
  async ({ request, context }) => {
    context.set(userId, await findUserId(request))
  },
]
```

A loader or action can import the same key and call `context.get(userId)`. The result is a string or
`null`. Reading a key that no middleware set throws an error.

Each request starts with a fresh context. See the [middleware guide](../guides/server.md) for
middleware examples and [cookies](../guides/cookies.md) for passing values between requests.

### Responses and redirects

A route loader can control the HTTP response as well as the data it returns.

- [`response(data, options)`](../guides/responses-and-redirects.md) sets the page's status or
  headers while letting the route render. With
  `response({ product: null }, { status: 'not_found' })`, a direct visit returns HTTP 404 and the
  component receives `null` in `data.product`.
- `redirect('/sign-in')` returns a redirect to another path in the app.
- A native Fetch `Response` supplies the response body, status, and headers directly in place of a
  rendered page.

## Redux and RTK Query

A **Redux store** holds state that different parts of an app can read and update. Waypoint creates a
fresh store for each server request. In the browser, the same store stays available across
[client-side navigations](#navigation). Use `defineStore` to add your own state.

| Where to keep state   | When to use it                                             |
| --------------------- | ---------------------------------------------------------- |
| URL                   | The value should be part of a bookmark or shared link.     |
| React component state | Only the mounted component needs the value.                |
| Redux store           | Several components or pages need the value during a visit. |
| Server database       | The value should persist across visits and devices.        |

**RTK Query** is the data fetching and caching library in [Redux Toolkit](../guides/redux.md).
Register an API with `defineStore({ apis: [weatherApi] })` to let Waypoint transfer its query
results to the RTK Query cache in the browser. A component that requests the same endpoint with the
same arguments can [reuse the cached result](../guides/rtk-query.md#reuse-the-browser-cache).

## TypeScript

Waypoint infers component props from module exports. For example, changing a loader's return type
changes the type of `data` in a route without a selector.

- `Route.Props` describes what the page receives. `Route.SelectArgs` gives a selector the original
  loader result. Use `Route.Action<'rename'>` when passing one action to a child.
- `Component.Props` includes the fields you declare in an exported `Inputs` type or interface. Those
  are the props you pass in JSX.
- `Route.LoaderArgs` describes the arguments to a route loader. `Component.LoaderArgs` also includes
  the caller's inputs in `props`. See
  [typing loader arguments](../guides/type-inference.md#type-loader-arguments).

A link template like `/books/:id` requires an `id` in `params`. With optional
[route registration](../guides/type-inference.md#check-links-against-your-routes), `Register.routes`
also lets TypeScript check that the template appears in your route configuration. Your loader still
needs to validate the value of `params.id` at runtime.

See the [API reference](../api/index.md) for the public types and where to import them.
