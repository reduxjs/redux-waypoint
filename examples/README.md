# Redux Waypoint examples 🧭

Run an example in a new project with npm or pnpm. Replace `basic` with any directory name in the table.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template basic
cd my-app
pnpm dev
```

```sh
npm create @reduxjs/waypoint@latest my-app -- --template basic
cd my-app
npm run dev
```

The CLI creates the Storefront starter. For all 14 checkpoints, [download the tutorial project](storefront/README.md#download-starter-project).

| Example                                    | Application              | What it shows                                                                          |
| ------------------------------------------ | ------------------------ | -------------------------------------------------------------------------------------- |
| [`storefront`](storefront)                 | Waypoint Outfitters      | Storefront starter with a homepage, product catalog data and illustrations             |
| [`basic`](basic)                           | Todo list                | Config-based routes, loaders, actions, `select`, Redux state and navigation            |
| [`file-routing`](file-routing)             | Book catalog             | Routes discovered from files, shared layouts, dynamic parameters and validated search  |
| [`rsc`](rsc)                               | Article reader           | Server-only components composed with interactive client components                     |
| [`streaming`](streaming)                   | Project dashboard        | Deferred loader data, `Pending`, `ErrorBoundary`, `read()` and native Suspense         |
| [`ancestor-data`](ancestor-data)           | Nested project workspace | Reading a named parent route's data with `useRouteData` and `routeData`                |
| [`managed-components`](managed-components) | Product comparison       | Components with their own loaders, typed props and independent loading                 |
| [`middleware`](middleware)                 | Private notebook         | Application and route middleware, request context, authorization and redirects         |
| [`forms`](forms)                           | Contact editor           | Typed actions, validation, preserved fields, pending state and progressive enhancement |
| [`rtk-query`](rtk-query)                   | Weather dashboard        | RTK Query results loaded on the server and hydrated into the browser's cache           |
| [`activity-feed`](activity-feed)           | Project activity feed    | API routes, RTK Query infinite queries, batched lookups and tag invalidation           |
