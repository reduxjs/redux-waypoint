# Documentation inventory

This is the contributor backlog. The [docs README](./README.md) links to the pages readers can use
today. The filenames below are proposals, relative to the directory named in each section. Follow
the [authoring conventions](./contributing.md) when turning a proposal into a page.

All 14 [storefront chapters](./tutorial/index.md) are published. Follow the
[checkpoint instructions](../examples/storefront/checkpoints/README.md) when changing the store.

## API reference

Group closely related symbols on a page under `api/`. Verify names against the
[package exports](../packages/waypoint/package.json) and
[public entry point](../packages/waypoint/src/index.ts). Leave `internal/*`, generated Vite modules,
and private helper types out of the reference.

### Routes, navigation, and modules

- `routes.md` covers `defineRoutes`, `route`, `layout`, `index`, `RouteManifest`, `Params`, and
  optional augmentation of `Register` with `routes`.
- `navigation.md` covers `Link`, `LinkProps`, `useNavigate`, `useNavigation`, and `useRevalidate`.
- `route-modules.md` covers the default view, `Route.Props`, `Route.Action`, `RouteProps`,
  `children`, `params`, `search`, and the named exports `loader`, `select`, `middleware`, `actions`,
  `Pending`, and `ErrorBoundary`. Only routes with client views can declare `actions`.
- `managed-components.md` covers discovery, the default view, `Inputs`, `Component.Props`,
  `ComponentProps`, JSON inputs, children, and optional `loader`, `select`, `Pending`, and
  `ErrorBoundary` exports. Keep middleware and actions on routes. Document how hydration matches
  instances by position, how equivalent inputs share loader work, and how encoded input size limits
  affect independent loads and refreshes.
- `loaders-and-selectors.md` covers `LoaderArgs`, `ComponentLoaderArgs`, `SelectArgs`, `loaderData`,
  `data`, and the selector's `read`. A managed component loader returns a record and cannot set the
  page response.
- `route-data.md` covers `useRouteData`, `RouteData`, and `routeData` in route selectors. Both infer
  the ancestor module from an optional `routeId` via `NamedRouteModules`, or accept an explicit
  module type and pattern. `routeData` and `read` come from selector arguments.
- `fallbacks.md` covers `PendingProps`, `ErrorBoundaryProps`, error messages, and optional `retry`.

### Actions, forms, and the store

- `actions.md` covers `action`, `Action`, `ActionArgs`, `ActionCall`, `ActionOptions`,
  `ActionResult`, and `ActionIssue`, including input validation, `preserve`, and `revalidate`.
- `form.md` covers `Form`, `FormProps`, `FormFields`, `FormResult`, `RouteActionCall`, and native
  submissions.
- `store.md` covers the default export of `store.ts`, `defineStore`, its `reducer`, `middleware`,
  and `apis` options, and `RouteState`.

### Requests and responses

- `middleware.md` covers `middleware.server.ts`, application and route `middleware`,
  `RequestMiddleware`, `RequestMiddlewareArgs`, and the application's `reportError` export with
  `RequestErrorReporter`.
- `request-context.md` covers `createContextKey`, `ContextKey`, `MiddlewareContext`,
  `RequestContext`, and `requestContext` for RTK Query.
- `document.md` covers the `documentRendering`, `documentAttributes`, and `documentNonce` context
  keys and `DocumentAttributes`.
- `responses.md` covers `response`, `ResponseRecord`, status and header precedence, `redirect` for
  internal paths, and native Fetch `Response` handling.

### Configuration and serving

- `typescript.md` covers `@reduxjs/waypoint/tsconfig.json`, `@reduxjs/waypoint/tsconfig.node.json`,
  `jsxImportSource`, the `Route` and `Component` namespaces, `waypoint.d.ts`, and
  `waypoint typegen [--check]`. TypeScript selects the `jsx-runtime` and `jsx-dev-runtime` entry
  points.
- `vite.md` covers [`@reduxjs/waypoint-vite`](../packages/waypoint-vite/src/index.ts), `waypoint`,
  `WaypointOptions`, route discovery, `routes`, `routesDir`, `componentsDir`, `store`, and
  `middleware`.
- `standalone-server.md` covers
  [`@reduxjs/waypoint-server`](../packages/waypoint-server/src/index.ts), `createWaypointServer`,
  the `waypoint-server` CLI, `HOST`, `PORT`, `WAYPOINT_OUT_DIR`, `server.mjs`, and `client/`.
- `node-adapter.md` covers [`@reduxjs/waypoint-node`](../packages/waypoint-node/src/index.ts) and
  `createNodeHandler` for adapting a Fetch handler to Node.js.

## Examples

The [examples index](./examples/index.md) is the inventory of runnable apps. Add new apps there
alongside their [repository entries](../examples/README.md). When an app needs a longer walkthrough,
use its directory name for the page under `docs/examples/` and link to the source files that
demonstrate each step.
