# Nested project workspace

A project page with two tabs, an overview and a task list, inside a shared project layout. It shows how routes read
the data of the routes that enclose them instead of loading it again:

- A **layout route** at `/projects/:projectId` validates its `params` with a schema, loads the project, and **selects**
  it together with a star kept in the browser's **Redux** store.
- The **overview** reads the layout's validated `params` and selected `data` with `useRouteData`.
- The **tasks** page reuses the layout's `params` schema for its own loader. Its selector reads the layout with
  `routeData` and waits for its own deferred tasks with `read`.
- Starring the project updates the layout and both pages at once, with no request to the server.

Project IDs are lowercase slugs, so `/projects/Book-Swap` answers 400 before any loader runs. A project that doesn't
exist, such as `/projects/bake-sale`, shows the project route's `Error` view.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-ancestor-data... build
pnpm --filter waypoint-example-ancestor-data start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run
`pnpm --filter waypoint-example-ancestor-data dev`.

## Read these first

1. `routes.ts` nests the overview and the tasks inside the project layout.
2. `routes/project.tsx` has the `params` schema, the loader, and the `select` function that adds the star.
3. `routes/overview.tsx` reads the project with `useRouteData`.
4. `routes/tasks.tsx` forwards the project's `params` schema and reads the project with `routeData` in its selector.
5. `store.ts` defines the Redux slice for starred projects.
