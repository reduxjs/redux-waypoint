---
title: Core Concepts
sidebar:
  order: 4
---

In the [Quick Start](./quick-start.md), you can open `/todos/1` in a new tab, mark **Water the plants**
done, and follow **All todos** back to the list. Both pages show the change, even though the button
only appears on one of them. How does the list know what happened?

To answer that, follow the same todo through three steps. The URL identifies it, a loader reads it,
and an action changes it.

## Routes connect URLs to React components

A **route** pairs a URL pattern with a file called a **route module**. For example,
`route('todos/:id', './routes/todo.tsx')` matches both `/todos/1` and `/todos/2`. Waypoint gives the
module the matching part of the path as a string in `params.id`.

The URL can also describe how to display a page. Suppose you add a filter at `/?show=open`. The
list loader can read `search.show` to decide which todos to return. Putting the filter in the URL
lets someone bookmark the filtered list or send it to a friend.

A single URL can match several routes. Here's how the [runnable todo app](../../examples/basic/routes.ts)
adds a shared layout to the two pages from the Quick Start.

```ts title="routes.ts"
import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [index('./routes/todos.tsx'), route('todos/:id', './routes/todo.tsx')]),
])
```

At `/`, Waypoint passes the index page to the layout as `children`. At `/todos/1`, it passes the detail
page instead. The [layout component](../../examples/basic/routes/root.tsx) can put a header above
`children` once and share it across both pages.

## Loaders read data on the server

Open `/todos/1` directly. Waypoint matches the route and runs its `loader` on the server. The loader
looks up `params.id` and returns a snapshot of the todo. Waypoint renders the module's default React
component with that snapshot in `data.todo` and sends HTML to the browser.

The loader and component can live in the same file. The loader can import a database helper from
a `.server.ts` file, and the component can use the result without importing that helper itself.
Choose the fields you return carefully. A visitor can read the data you send to the browser, even
if the component only displays the title.

If your todos are private, [middleware](../guides/server.md) can check who made the request before
the loader runs. For example, it can redirect a signed-out visitor to a login page.

The connection also works in TypeScript. `RouteProps<Module>` infers the component's props from the
module's exports. In the Quick Start, the loader can return a todo or `null`, so TypeScript reminds
you to handle a missing todo before reading its title.

## Links navigate without reloading the document

Now start at `/` and click **Water the plants**. Once React is running in the browser, Waypoint
handles the `Link` click, requests the destination from the server, and updates the page in place.
The same detail loader runs whether you follow the link or open the URL directly.

This distinction matters when you decide where to keep state. A shared preference can survive a
client navigation, while opening the URL in a new tab starts a fresh application.

## Actions change data and loaders read it back

Click **Mark done** on the detail page.

1. The button calls `actions.setDone(true)`. Waypoint sends the new value to the server.
2. The action handler gets the todo ID from `params.id`, checks the input, and saves the change.
3. After the action succeeds, Waypoint runs the current page's loaders again by default. This is
   called **revalidation**.
4. The detail component receives the updated todo in `data`. It displays **Done** and changes the
   button label to **Reopen**.

The list page wasn't on screen, so its loader didn't need to run during that update. When you follow
**All todos**, the list loader reads the same server records and sees the change. The button never
needs to find the list component or tell it which item changed.

Try opening the todo in two tabs. Mark it done in one. The other tab still shows its earlier snapshot
until it asks the server for fresh data. Reload that tab to see the change.

## Decide where state belongs

Suppose you want to hide completed todos. Where should you keep that choice?

- **In the URL** if a link should open the same filtered list for anyone who follows it.
- **In React state** if the choice only matters while a particular component is on screen.
- **In the shared store** if the choice should follow you between pages without changing the URL.

Waypoint creates a Redux store for you. You can use loaders and actions without configuring it.
The [runnable list route](../../examples/basic/routes/todos.tsx) goes a step further. It exports a
`select` function that combines the loaded todos with a **Hide completed** preference from the store.

The original list remains available in `loaderData.todos`. The component gets the filtered list in
`data.todos`. Changing the preference can update the display without asking the server for the same
todos again.

## When part of a page is slow

Imagine the todo now has a long activity history. You want to show the title and **Mark done** button
while the history loads. Await the todo in the loader and return the history as a promise in a field
of the result. Waypoint can stream that field as soon as it resolves.

By default, the component's `data` waits for the loader's top-level promise fields. To show the todo
sooner, use `select` to return just the todo. A child component can read the history promise from
`loaderData` with React's `use` inside a `Suspense` boundary. Only that part of the page needs a
loading message.

See how the [project dashboard](../../examples/streaming/routes/project.tsx) renders its activity list
separately from the project summary.

## When a component needs its own data

A route loader is a good fit when the URL tells you what to load. What if users can add several
todo cards to a dashboard without changing the URL? Each card needs a different ID, and you might
only know which cards to load after a user chooses them.

A **managed component** can export its own loader. The parent passes an ID as a prop, and the loader
uses that ID to fetch the card's data. Each card can show its own `Pending` or `ErrorBoundary` view
while the others stay visible. The [product comparison example](../../examples/managed-components/routes/compare.tsx)
uses this pattern to load one [product card](../../examples/managed-components/components/ProductCard.tsx)
at a time.

Continue to [Tutorial: Storefront App](../tutorial/index.md) to put these ideas to work in a store.
