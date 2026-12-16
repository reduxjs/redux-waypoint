---
title: Core Concepts
sidebar:
  order: 4
---

You can use a Waypoint route to describe a whole page or just the part that changes
when you follow a link. For instance, a project's header can stay on screen while
you switch between its issues and settings. Each part can load its own data.

| Concept                                       | What it does                                        |
| --------------------------------------------- | --------------------------------------------------- |
| [Route](#routes-and-matches)                  | Pairs a URL pattern with the file that handles it.  |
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

A **route** pairs a path pattern like `/books/:id` with a [route module](#route-modules).
When you visit `/books/42`, Waypoint compares the path with the patterns in your route
configuration. We say the URL **matches** this route, and the route gets `'42'` as
`params.id`.

Each part of the path between slashes is a **segment**. The kind of segment determines
what it can match.

- A **static segment** matches the text you wrote in the pattern. In `/books/:id`,
  `books` has to appear in the URL exactly as written.
- A **dynamic segment** like `:id` captures one value. That's how the same route can
  display book 42 or book 57.
- A **splat** (`*`) matches the rest of the path, however many segments are left.
  With `/files/*`, a visit to `/files/photos/lake.jpg` gives you `'photos/lake.jpg'`
  in `params['*']`.

Suppose we also have a page at `/books/new` for adding a book. The word `new` could
fit in `:id`, but a static segment takes priority. We can add the new book page without
teaching the book loader about a special ID called `'new'`.

**Search parameters** are the fields after the `?` in a URL. At `/books/42?tab=reviews`,
we still have the same book, and `search.tab` tells us which part of the page the reader
wants to see. A field that's present once gives you a string. A repeated key gives you
an array of strings, and a missing key gives you `undefined`. Your app decides which
values to accept. The [routing guide](../guides/routing.md#search-a-product-catalog)
shows how to handle a search someone can bookmark.

### Nested routes and layouts

One URL can match more than one route. For instance, `/projects/42/tasks` tells us both
which project we're looking at and which page of that project to display.

```ts title="routes.ts"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('projects/:projectId', './project.tsx', [
    index('./overview.tsx'), // /projects/42
    route('tasks', './tasks.tsx'), // /projects/42/tasks
  ]),
])
```

The project component serves as a **layout** for both pages. It can render a shared
header and put `{children}` just below it. Waypoint supplies the `children` prop based
on which child route matches.

- `index` defines the **index route**, the default child at the parent's own URL.
  At `/projects/42`, you'll see the overview under the header.
- `route` gives a child a path relative to its parent. The `'tasks'` entry puts the
  task list under that same header at `/projects/42/tasks`.
- `layout` is useful when you want a shared parent without adding anything to the URL.
  For example, we could wrap all the project pages in a site layout with a navigation bar.

With **config-based routing**, we describe the nesting with `defineRoutes`. Waypoint
automatically reads the `routes` export from `routes.ts` at the Vite project root.
With [file-based routing](../guides/routing.md#file-based-routing), Waypoint works out
the tree from the names of files and directories.

### Route modules

A **route module** is the file a route points to. Its default export is the React component
for that page or layout. That might be the only export on an “About us” page.

For a page where you edit a book, you can tell quite a bit about how it works just
by looking at the named exports.

- [`middleware`](#middleware-and-request-context) can check that you're allowed to edit the book.
- [`loader`](#loaders-and-selectors) looks up the book by ID.
- [`select`](#loaders-and-selectors) can combine the book with preferences from the store.
- [`actions`](#actions-and-forms) defines the changes you can make, like correcting a title.
- [`Pending` and `ErrorBoundary`](#pending-states-and-errors) give React something to show
  while the book loads or if the request fails.

It's fine to have server code and a component with click handlers in the same file.
Waypoint's Vite plugin keeps the loader and action handlers on the server. The values you
return to the browser are a separate decision. If you return a whole customer record and
render only the name, the browser still gets the rest of that record.

## Navigation

The simplest way to get from one page to another is to follow a link. Waypoint's `Link`
renders an ordinary HTML link. Here `params` fills in the book ID and `search` adds the tab
to the query string. The resulting address is `/books/42?tab=reviews`.

```tsx
import { Link } from '@reduxjs/waypoint'

const id = '42'
const reviews = (
  <Link to="/books/:id" params={{ id }} search={{ tab: 'reviews' }}>
    Read reviews
  </Link>
)
```

You can right-click that link and open it in a new tab. The browser asks the server for
a new HTML document, just as it would if you'd pasted the URL into the address bar.

If React is already running and you click the link in the same tab, Waypoint can handle
the click. It still asks the server to load the destination, but React updates the page
in the existing document. That's **client-side navigation**. A shared layout can stay
mounted, so a menu you opened in the layout can stay open.

It's easy to mix up the names of the two navigation hooks.

- `useNavigate()` gives you a function to start a navigation from code. Pass
  `replace: true` if the new address should take the place of the current history entry.
- `useNavigation()` tells you about a navigation or [revalidation](#revalidation) that's
  already happening. A layout can use it to show which page you're waiting for.

## Loaders and selectors

A **loader** is a function Waypoint calls on the server to read data. For a route, the
URL often tells us what to look up. A loader can also use the incoming request and values
from [request context](#middleware-and-request-context), such as the signed-in user's ID.

Suppose we have an issues page with an “Assigned to me” checkbox. We'd like to be able
to switch that filter on and off without waiting for the server each time. Our loader
can start by getting all the issues the user is allowed to see.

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

The issues come from the server, and we'll keep the checkbox setting in our
[Redux store](#redux-and-rtk-query). A **selector** is a synchronous function that can
use both to decide what the component should display. It can also read `params` and
`search` from the URL. Here's the `select` export from the same route module.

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

Say the loader found 12 issues, and you're assigned to 3 of them. Checking the box
sets `onlyMine` to `true` in the store. Waypoint runs `select` again, and now the route
component has two different lists available to it.

- `loaderData.issues` still has all 12 issues. `loaderData` holds the original loader result.
- `data.issues` has the 3 issues the selector picked out. The component can keep rendering
  `data.issues.map(...)` whether the box is checked or not.

Uncheck the box and the selector can return all 12 issues without another server request.

You can leave out `select` when the loader already returns what the component needs.
In either case, Waypoint waits for promises in the top-level fields of `data` before
rendering that component. See [Streaming](#streaming) for how to let one field arrive later.

### Ancestor data

An **ancestor** is a route above yours in the [matched route tree](#nested-routes-and-layouts).
If the project route already loads the project, the tasks page can use that result too.

Waypoint starts the matched route loaders in parallel. The tasks loader can start reading
tasks right away using the project ID from the URL. By the time we need the project's
name for display, we can read it in a component or a selector.

- [`useRouteData`](../../examples/ancestor-data/routes/overview.tsx) is a hook. In a client
  component, `useRouteData<Project>('/projects/:projectId')` gives you the enclosing client
  route's `params`, `search`, `loaderData`, and the `data` its component is displaying.
- [`routeData`](../../examples/ancestor-data/routes/tasks.tsx) is a function Waypoint passes
  to a route's `select`. Use `routeData<Project>('/projects/:projectId')` to read the
  ancestor's URL inputs and `loaderData` and make your own selection.

In both cases `Project` is the type of the parent module. We use its full pattern, including
`:projectId`, because we're identifying a route that could be showing any project.

## Actions and forms

An **action** is a server function a page can call to make a change. Suppose the
settings page for a project lets you edit its name. We can give the page a `rename`
action by including it in the route module's `actions` export.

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

Routes that declare actions need a component that runs in the browser. Waypoint gives
that component an `actions` prop. How you [call an action](../guides/data.md#calling-an-action)
depends on the UI you're building.

- `actions.rename({ name: 'Community garden' })` calls the action directly. You can
  `await` the result and handle a rejected promise yourself.
- `useAction(actions.rename)` helps when a button needs to show that it's busy. The
  hook gives you a `submit` function along with `pending` and `result`.
- `<Form action={actions.rename}>` collects named text fields for you. The value of
  `<input name="name" />` becomes `input.name` in the handler. The form can submit
  even before React starts or with JavaScript disabled.

Whichever way we submit the change, `renameProject` runs on the server. It's up to us
to check the input and the user's permission to edit the project in that handler.
A successful save triggers [revalidation](#revalidation) by default.

If the name is invalid, the handler can return issues with `response` and status
`'unprocessable_content'` (422). We put `'name'` in `preserve` so the form can
[show the submitted value alongside the error](../guides/data.md#keep-edits-visible-after-validation).
That lets someone fix a typo without retyping the whole name.

A search form has a different job. We want the search terms to end up in the URL so we
can share the results. [A form with `method="get"`](../guides/routing.md#search-a-product-catalog)
starts a navigation with those fields in the query string.

### Revalidation

**Revalidation** means asking the server for fresh data for the page you're already on.
By default it happens after a successful action.

Imagine renaming a project in a form on the settings page. The old name also appears
in a header rendered by the project layout. The settings page doesn't need to find that
header or send it the new name. Waypoint runs the loaders for the current page again,
including the layout's loader. Both components get the new name from the same place
they got the old one.

You can also request a refresh yourself. For instance, a colleague might have changed
the project while you were looking at it.

```tsx
import { useRevalidate } from '@reduxjs/waypoint'

function RefreshButton() {
  const refresh = useRevalidate()
  return <button onClick={refresh}>Refresh</button>
}
```

If your app already refreshes the affected data another way, an action can opt out of
the usual refresh with `revalidate: false`. The [activity feed](../../examples/activity-feed/routes/activity.tsx)
does this because it updates its RTK Query cache after a post.

## Components and rendering

Waypoint chooses a **route component** by matching the URL. Inside it you can use ordinary
React components, just as you would anywhere else. If a page already has an array of
products, it can pass each product to a card as a prop.

### Managed components

Imagine comparing two products side by side. You decide to add a third and the page
has the ID you picked, but it hasn't loaded the price or specifications yet. If the
card can load those details for itself, we can reuse it anywhere we have a product ID.

A **managed component** can export its own `loader`. By default, the Vite plugin looks
for these components in `components/`. When you render
`<ProductCard productId="kettle" />`, the [card's loader](../../examples/managed-components/components/ProductCard.tsx)
gets `'kettle'` in `props.productId`. The browser can request a new card independently
while the other cards stay on screen.

Like a route module, a managed component can export `select`, `Pending`, and `ErrorBoundary`.
Keep actions and middleware on the route. See the [components guide](../guides/components.md)
for examples of where each kind of component fits.

### React Server Components

Take a look at the [article reader](../../examples/rsc/routes/articles/[slug]/index.server.tsx).
It has a page of text and an “I've read this article” checkbox. Both appear in the
initial HTML, but only one needs to respond to clicks.

- **Server rendering** is how React produces that HTML. Even the component with the
  checkbox can render on the server.
- **Hydration** is how React attaches behavior to the page in the browser. Now the
  checkbox's change handler can update React state.
- A **Server Component** runs only on the server. The article page is a `.server.tsx`
  file, so the browser gets the rendered article and the code for the interactive
  checkbox. The code that reads and formats the article stays on the server.

### Streaming

A dashboard's task count might be ready long before its activity history. If we `await`
both queries in the loader, we make the reader wait for both before we send any of the
page. **Streaming** lets us send the parts that are ready and fill in the rest later.

Here the loader starts both requests and returns an object containing two promises.
We'd like to show the dashboard as soon as we know the task count, so `select` uses
`read` to wait for just the summary.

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

Why leave `activity` out of the selector's result? Waypoint waits for the top-level
fields of `data`. Including the activity promise there would hold up the dashboard.
We still have the original promise in `loaderData.activity`, so we can pass it down to
the one component that needs it.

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

When `LatestActivity` calls React's `use` with a promise that's still pending, React
shows the nearest `Suspense` fallback. Here the task count is outside that boundary.
You can read it while the activity panel says “Loading activity…”.

The [project dashboard](../../examples/streaming/routes/project.tsx) deliberately delays
the activity list so you can see the two parts appear at different times.

### Pending states and errors

When you add a card to a product comparison, the other cards are still useful. A route
or managed component can export two fallback views to keep the rest of the page visible.

- `Pending` can show a loading message right where the new card will appear.
- `ErrorBoundary` takes over if the loader or selector fails. Waypoint supplies the
  `error.message` you see here. The original server error stays on the server.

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

Why check for `retry`? Waypoint can offer to run a loader again when it knows which
loader produced the failed data. A programming error in a selector, for example, might
have nothing to do with a loader. You can try both a slow request and a failed request
in the [project dashboard](../guides/components.md#while-a-component-loads).

## Middleware and request context

**Middleware** runs on the server as part of handling a request. Suppose all the pages
under `/account` require sign-in. Checking the user in the parent loader would be too late
to stop a child loader from starting, since the loaders run in parallel. Route middleware
can check access before any of them run.

Where you declare middleware determines which requests it handles.

- **Application middleware** runs before Waypoint matches the URL. This is a good
  place to look up the signed-in user.
- **Route middleware** runs for the matched routes, from parent to child. A project
  route can use `params.projectId` to check whether that user belongs to the project.

Either kind can answer immediately or call `next()` and work with the response that
comes back, for instance to add a header.

**Request context** lets server code share a value for the lifetime of one request.
Here's how we could look up the user once, even if several loaders need the ID.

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

A loader or action can import the same key and call `context.get(userId)`. Setting the
value to `null` for a visitor who hasn't signed in is useful because reading a key that
nobody set throws an error.

The [private notebook](../guides/server.md) uses this pattern to check who owns a note.
Each request starts with a fresh context. To recognize a returning visitor, the notebook
reads a session ID from a [cookie](../guides/cookies.md) and looks up the user on the server.

### Responses and redirects

Most route loaders return a plain object for the component to display. Sometimes the
loader also needs to decide what HTTP response the browser should get.

- `response` lets you set the page's status and headers. For a missing product, return
  `response({ product: null }, { status: 'not_found' })`. A direct visit gets a 404,
  and you can still render a message inside the store's usual layout.
- `redirect` sends the visitor to another path in the app. For example, a loader can
  return `redirect('/sign-in')` if the visitor needs to sign in first.
- A native Fetch `Response` lets you answer the request yourself. You might use one
  to send a file download in place of the page.

## Redux and RTK Query

A **Redux store** holds state that different parts of an app can read and update.
Waypoint creates a fresh store for each server request. In the browser, the store
stays around as you follow links. You can add state of your own with `defineStore`.

Consider a filter for a list of issues. Where we keep the filter depends on how we
expect it to behave.

| Where the value lives | When we'd use it                                                  |
| --------------------- | ----------------------------------------------------------------- |
| URL                   | A teammate should see the same filter when you send them a link.  |
| React component state | The choice only matters while this list is on screen.             |
| Redux store           | You want the same preference on several pages in this tab.        |
| Server database       | You want the preference to follow your account to another device. |

[Redux Toolkit](../guides/redux.md) provides tools for working with Redux, including a
data fetching and caching library called **RTK Query**. Suppose a loader has already
fetched a forecast for Oslo. When a component in the browser asks for the same forecast,
we'd like to reuse what we just downloaded.

Registering the API with `defineStore({ apis: [weatherApi] })` lets Waypoint send the
loader's query results to the RTK Query cache in the browser. The
[weather dashboard](../guides/redux.md#reuse-a-query-result) uses the same endpoint
and city ID in both places, so the component can use that entry right away.

## TypeScript

If you rename a field in a loader, you'd like your editor to point out the components
that still use the old name. Waypoint's types let you describe one side of that
relationship and have TypeScript work out the other.

- `RouteProps<typeof import('./project')>` uses the exports of `project.tsx` to infer
  the component's `data` and the arguments it can pass to each action.
- `ComponentProps` does the same for a managed component's data. You also tell it
  which props the caller supplies in JSX.
- `LoaderArgs` describes what Waypoint passes to a route loader. A managed component
  uses `ComponentLoaderArgs` to include the caller's props. The
  [TypeScript guide](../guides/typescript.md#type-loader-arguments) shows how the
  view and its loader share that input type.

Waypoint can also help check your links. A template like `/books/:id` tells TypeScript
that the link needs an `id`. With optional [route registration](../guides/typescript.md),
`Register.routes` lets TypeScript check that the template itself appears in your route
configuration. Your loader still has to check that the book exists.

See the [API reference](../api/index.md) for the public types and where to import them.
