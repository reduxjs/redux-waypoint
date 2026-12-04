# Redux Waypoint 🧭 basic application

From the repository root, build the application and its workspace dependencies, then start the standalone server.

```sh
pnpm --filter waypoint-example-basic... build
pnpm --filter waypoint-example-basic start
```

Open [the home page](http://127.0.0.1:3000) and follow the links to `/projects/42` or `/projects/caf%C3%A9`. The projects layout loads the list and the nested route reads the project ID. On `/projects?sort=name`, the layout's loader dispatches a Redux action and its selector uses the preference to sort the links.

Choose **Reverse order**, then follow the links between projects. The list keeps its order because the projects layout stays mounted.

Visit `/projects/42?demo=slow` for the route's managed pending presentation followed by a deferred update. Visit `/projects/42?demo=error` to see the local error view inside the layout.

`routes/layout.tsx` wraps the home page in `routes/index.tsx` and the projects layout in `routes/projects/layout.tsx`. The project page lives in `routes/projects/[projectId]/index.tsx`. Waypoint discovers these files, and `store.ts` supplies the reducer configuration. For development run `pnpm --filter waypoint-example-basic dev`.

The projects layout validates `sort` and coerces `limit` to a number with Valibot. Choose **Show one project** to change the query while keeping the layout mounted. The project page independently validates its `demo` query and normalizes its project ID to NFC before the lookup. For example, `/projects/cafe%CC%81?limit=1` finds the Coffee map project. A zero or repeated `limit` returns HTTP 400.
