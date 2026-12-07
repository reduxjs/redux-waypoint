# Project dashboard

A project dashboard whose pages stream in as their data arrives. Each project page has some data ready at once, a
summary that takes about 0.8 seconds and an activity list that takes about 2 seconds. The delays are deliberate, so
you can watch the page fill in. It shows:

- A **loader** that returns ready values alongside **deferred** promises it doesn't wait for.
- A **selector** that waits for the summary with `read()`, so the route's **`Pending`** view shows until it arrives.
- An activity list rendered through React's native **`<Suspense>`** and **`use()`**, so the rest of the page shows
  first.
- An **`Error`** view with a **retry** button. The Comet project is archived and has no metrics, so its summary
  always fails and its page always shows the Error view.
- A layout whose links stay interactive while a page streams: leave a project before its activity arrives.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-streaming... build
pnpm --filter waypoint-example-streaming start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-streaming dev`.

## Read these first

1. `routes/project.tsx` has the loader with its deferred fields, the `select` that reads the summary, the `Pending`
   and `Error` views, and the `<Suspense>` boundary around the activity.
2. `projects.server.ts` holds the sample projects and the slow summary and activity reads.
3. `routes/dashboard.tsx` is the layout, which shows where the visitor is going while the next page loads.
