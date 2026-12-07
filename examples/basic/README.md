# Todo list

The canonical introduction to Redux Waypoint. A small todo list that shows the core authoring model:

- An explicit route tree declared with `defineRoutes`.
- A **loader** that reads the todos on the server for each page.
- **Actions** that add, complete and remove todos, after which the page loads fresh data.
- A **selector** that combines the loader's data with a preference kept in the browser's **Redux** store.
- **Navigation** with `Link`, a pending indicator from `useNavigation`, and a redirect from an action.

The todos live in the server's memory, so they reset when the server restarts.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-basic... build
pnpm --filter waypoint-example-basic start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-basic dev`.

## Read these first

1. `routes.ts` declares the pages: a root layout, the list at `/` and a page for each todo at `/todos/:id`.
2. `routes/todos.tsx` has the list's `loader`, its `actions`, and the `select` function that hides completed todos.
3. `routes/todo.tsx` validates the `:id` parameter and removes a todo with an action that redirects.
4. `store.ts` defines the Redux slice for the "Hide completed todos" preference.
