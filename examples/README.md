# Redux Waypoint examples

Each directory here is a small application that shows one part of Redux Waypoint. They don't share code, so you can
read any of them on its own. Every example keeps its data in the server's memory and needs no database, account or
outside service.

Start with [`basic`](basic). It covers the core authoring model that the other examples build on: routes, loaders,
actions, selectors, Redux state and navigation.

| Example                                    | Application              | What it shows                                                                          |
| ------------------------------------------ | ------------------------ | -------------------------------------------------------------------------------------- |
| [`basic`](basic)                           | Todo list                | Explicit routes, loaders, actions, `select`, Redux state and navigation                |
| [`file-routing`](file-routing)             | Book catalog             | Routes discovered from files, shared layouts, dynamic parameters and validated search  |
| [`rsc`](rsc)                               | Article reader           | Server-only components composed with interactive client components                     |
| [`streaming`](streaming)                   | Project dashboard        | Deferred loader data, `Pending` and `Error` views, `read()` and native Suspense        |
| [`ancestor-data`](ancestor-data)           | Nested project workspace | Reading a parent route's inputs and data with `useRouteData` and `routeData`           |
| [`managed-components`](managed-components) | Product comparison       | Components with their own loaders, typed props and independent loading                 |
| [`middleware`](middleware)                 | Private notebook         | Application and route middleware, request context, authorization and redirects         |
| [`forms`](forms)                           | Contact editor           | Typed actions, validation, preserved fields, pending state and progressive enhancement |
| [`rtk-query`](rtk-query)                   | Weather dashboard        | RTK Query results loaded on the server and hydrated into the browser's cache           |
| [`activity-feed`](activity-feed)           | Project activity feed    | RTK Query infinite queries, batched lookups, mutations and tag invalidation            |

## Run an example

From the repository root, install once, then build and start the example you want:

```sh
pnpm install
pnpm --filter waypoint-example-basic... build
pnpm --filter waypoint-example-basic start
```

Then open http://127.0.0.1:3000. Replace `basic` with any directory name above. Each example's README lists the files
worth reading first.
