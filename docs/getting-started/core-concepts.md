---
title: Core Concepts
sidebar:
  order: 4
---

Waypoint connects URLs to React components. A single URL can match several routes, each responsible
for a different part of the page and the data it needs.

| Concept                                       | What it does                                 |
| --------------------------------------------- | -------------------------------------------- |
| [Route](#routes-and-matches)                  | Maps a path pattern to a file.               |
| [Layout](#nested-routes-and-layouts)          | Wraps child pages in shared UI.              |
| [Navigation](#navigation)                     | Moves the browser to another URL.            |
| [Loader](#loaders-and-selectors)              | Reads data on the server.                    |
| [Selector](#loaders-and-selectors)            | Derives what a component displays.           |
| [Action](#actions-and-forms)                  | Handles a change on the server.              |
| [Revalidation](#revalidation)                 | Refreshes data at the current URL.           |
| [Managed component](#managed-components)      | Uses its props to load data independently.   |
| [Streaming](#streaming)                       | Shows parts of a page as their data arrives. |
| [Middleware](#middleware-and-request-context) | Checks requests and can change responses.    |
| [Redux store](#redux-and-rtk-query)           | Shares state across pages.                   |

## Routes and matches

A **route** pairs a path pattern with a file called a **route module**. When a URL's path fits the
pattern, Waypoint has a **match**. The match identifies the module to render and the values to put
in `params`.

- **Static segments** match literally. The path `/books/new` takes precedence over `/books/:id`
  when both match.
- **Dynamic segments** capture one value. With the pattern `/books/:id`, the path `/books/42`
  sets `params.id` to `'42'`.
- **Splats** capture the rest of the path. With the pattern `/files/*`, the path
  `/files/photos/lake.jpg` sets `params['*']` to `'photos/lake.jpg'`.

**Search parameters** describe options for the same path. At `/books/42?tab=reviews`,
`params.id` is `'42'` and `search.tab` is `'reviews'`. Repeated search keys produce arrays of
strings. Your app supplies defaults and validates these values.

### Nested routes and layouts

At `/projects/42/tasks`, a project route can render a header and a nested tasks route can render the
list below it. The parent places the child page in its UI by rendering `children`.

```ts title="routes.ts"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('projects/:projectId', './project.tsx', [
    index('./overview.tsx'), // /projects/42
    route('tasks', './tasks.tsx'), // /projects/42/tasks
  ]),
])
```

- A **layout** shares UI across child routes. The `layout` helper adds a parent without adding a URL segment.
- An **index route** is the default child at its parent's URL. A project overview at `/projects/42`
  can occupy the same space as the task list at `/projects/42/tasks`.

Config-based routing describes this tree with `defineRoutes`, `route`, `layout`, and `index`.
[File-based routing](../guides/routing.md#file-based-routing) lets the Vite plugin discover it from
filenames and directories.

### Route modules

The default export of a route module is the React component for the page or layout. Named exports
such as `loader`, `select`, `actions`, and `middleware` describe what the route does. Waypoint's Vite
plugin keeps server operations out of the browser bundle, so they can live in the same file as the
component. Data returned to a client component is visible to the browser.

## Navigation

Opening a URL directly requests an HTML document. During **client navigation**, Waypoint requests
the destination from the server and updates the existing document. A shared layout can stay mounted
while its child changes.

`Link` renders an HTML anchor. This link points to `/books/42?tab=reviews` and works even before
React starts.

```tsx
import { Link } from '@reduxjs/waypoint'

const id = '42'
const reviews = (
  <Link to="/books/:id" params={{ id }} search={{ tab: 'reviews' }}>
    Read reviews
  </Link>
)
```

- `useNavigate()` returns a function for navigating from code. The `replace` option replaces the
  current browser history entry.
- `useNavigation()` reports a pending navigation or refresh and its destination.

## Loaders and selectors

A **loader** reads data on the server. Waypoint starts the matched route loaders in parallel.
Each loader can use the request, URL inputs, request context, and store.

<!-- typecheck
```ts group="issues" title="issues.server.ts"
export declare function listIssues(): Promise<{ title: string; assignedToMe: boolean }[]>
```
-->

```tsx group="issues" title="issues.tsx"
import { listIssues } from './issues.server'

export async function loader() {
  return { issues: await listIssues() }
}
```

A **selector** is an optional, synchronous `select` function. It can combine loader results with
URL inputs and Redux state. In the same route module, this selector applies an **Assigned to me**
preference.

```ts group="issues"
import type { SelectArgs } from '@reduxjs/waypoint'

type Inputs = SelectArgs<typeof import('./issues')>
type State = { onlyMine: boolean }

export function select(state: State, { loaderData }: Inputs) {
  const { issues } = loaderData
  if (!state.onlyMine) return { issues }

  return { issues: issues.filter((issue) => issue.assignedToMe) }
}
```

- `loaderData` is the original object returned by the loader. It still contains every issue.
- `data` is the selector's result. Changing `onlyMine` updates `data.issues` without fetching the issues again.

Without a selector, `data` comes from the loader. In both cases, Waypoint resolves top-level promises
in `data` before rendering the component.

### Ancestor data

An **ancestor** is a route higher in the matched tree. A tasks page can reuse the project its parent
loaded. Both lookups take the parent's full pattern and its module type, here called `Project`.

- In a [client component](../../examples/ancestor-data/routes/overview.tsx),
  `useRouteData<Project>('/projects/:projectId')` reads an enclosing client route's `params`,
  `search`, `loaderData`, and displayed `data`.
- In a [route selector](../../examples/ancestor-data/routes/tasks.tsx),
  `routeData<Project>('/projects/:projectId')` reads the ancestor's URL inputs and `loaderData`.
  The child can make its own selection from those values.

## Actions and forms

An **action** is a server operation, such as renaming a project. A route with a client view declares
each operation with `action` in its `actions` export. The component calls it through the `actions` prop.
The handler is responsible for validating input and checking permissions before saving a change.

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

In the component, `<Form action={actions.rename}>` submits named text fields to `renameProject`,
even with JavaScript disabled. An `<input name="name" />` supplies the handler's `input.name`.

A handler can report validation issues with `response` and status `'unprocessable_content'` (422).
`preserve` names the fields the form can [show again for correction](../../examples/forms/routes/contact.tsx).

### Revalidation

**Revalidation** asks the server for fresh data for the current page while keeping the same URL.
It happens by default after a successful action. Renaming a project can update both the page title
and the name in a parent layout, even if only the page has an edit form.

`useRevalidate()` returns a function for requesting a refresh.

```tsx
import { useRevalidate } from '@reduxjs/waypoint'

function RefreshButton() {
  const refresh = useRevalidate()
  return <button onClick={refresh}>Refresh</button>
}
```

An action can opt out of the usual refresh with `revalidate: false`, for example when the app
refreshes a query cache itself.

## Components and rendering

A **route component** renders because its route matched. Other React components render wherever
their parents include them in JSX.

### Managed components

A **managed component** can have its own loader, selector, and fallback views. Its loader receives
props from the caller. With `<ProductCard productId="kettle" />`, the
[card's loader](../../examples/managed-components/components/ProductCard.tsx) reads `'kettle'` from
`props.productId`. Adding a card to a comparison doesn't require a new route or a page refresh.
Actions and middleware belong to routes.

### React Server Components

**Server rendering** produces HTML for the initial page. React then attaches behavior to interactive
components in the browser, a process called **hydration**.

A **Server Component** runs only on the server. For example, an
[article page](../../examples/rsc/routes/articles/[slug]/index.server.tsx) in a `.server.tsx` file
can include an interactive checkbox. The browser receives the rendered article and the code for
the checkbox. The code that reads and formats the article stays on the server.

### Streaming

When a route loader awaits a slow query, the whole page waits. Returning the promise as a field of
the loader result lets Waypoint send the first part of the page and **stream** the value later.

This dashboard starts both requests together. Its `select` export calls `read()` on the summary
promise, so the dashboard can render as soon as the summary is ready.

<!-- typecheck
```ts group="streaming" title="reports.server.ts"
export declare function readSummary(): Promise<{ openTasks: number }>
export declare function readActivity(): Promise<string[]>
```
-->

```tsx group="streaming" title="dashboard.tsx"
import type { SelectArgs } from '@reduxjs/waypoint'
import { readActivity, readSummary } from './reports.server'

export function loader() {
  return { summary: readSummary(), activity: readActivity() }
}

type Inputs = SelectArgs<typeof import('./dashboard')>

export function select(_state: unknown, { loaderData, read }: Inputs) {
  return { summary: read(loaderData.summary) }
}
```

The route component gets the resolved summary in `data` and the original activity promise in
`loaderData`. Only `LatestActivity` calls React's `use()` on that promise.

```tsx group="streaming"
import type { RouteProps } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

type Props = RouteProps<typeof import('./dashboard')>

export default function Dashboard({ data, loaderData }: Props) {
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

If activity is still loading, `Suspense` shows its fallback while the task count stays visible.
See the [project dashboard](../../examples/streaming/routes/project.tsx) for a runnable example.

### Pending states and errors

- `Pending` shows a temporary view for a route or managed component while its data loads.
- `ErrorBoundary` shows a fallback if loading or selection fails. When Waypoint can identify the
  loader responsible for the failure, the boundary receives a `retry` function.

```tsx
import type { ErrorBoundaryProps } from '@reduxjs/waypoint'

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <div role="alert">
      {error.message}
      {retry && <button onClick={retry}>Try again</button>}
    </div>
  )
}
```

## Middleware and request context

**Middleware** runs on the server around a request. Application middleware runs first, followed by
matched route middleware from parent to child. Middleware can redirect a signed-out visitor before
loaders run, or call `next()` and add headers to the response.

**Request context** shares server-only values within one request. Middleware can look up the
signed-in user once and store their ID under a key created with `createContextKey`.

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

Loaders and actions can then call `context.get(userId)` with that same key.

### Responses and redirects

- `response({ product: null }, { status: 'not_found' })` lets a route loader return a 404 status
  while the page renders a missing product inside the store layout.
- `redirect('/sign-in')` sends the visitor to another path in the app.
- A native Fetch `Response` can answer the request directly, for example with a file download.

## Redux and RTK Query

Waypoint creates a **Redux store** for you. On the server, a store belongs to one request. In the
browser, it can keep shared state across client navigations. Use `defineStore` to add your own state
when you need it.

| Where a value belongs | Example                                      |
| --------------------- | -------------------------------------------- |
| URL                   | A filter someone can bookmark or share       |
| React component state | Whether a menu is open                       |
| Redux store           | A display preference shared by several pages |
| Persistent storage    | An order someone can open again tomorrow     |

**RTK Query** is Redux Toolkit's data fetching and caching library. With an API registered through
`defineStore({ apis: [weatherApi] })`, a loader can populate the cache on the server and a component can
[reuse the same entry in the browser](../guides/redux.md#reuse-a-query-result).

## TypeScript

`RouteProps` and `ComponentProps` infer the data a view receives from its module's exports.
For example, `RouteProps<typeof import('./project')>` infers both `data` and `actions` for a project page.
The action handler's first parameter determines what callers can pass. Optional
[route registration](../guides/typescript.md) lets TypeScript check templates like `/books/:id`
against your route configuration.

See the [guides](../guides/index.md) for working examples and the [API reference](../api/index.md)
for exports by package.
