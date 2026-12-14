# Documentation inventory

This is the contributor backlog. The [documentation home](./index.md) links to the pages readers can use
today. The filenames below are proposals, relative to the directory named in each section. Follow the
[authoring conventions](./README.md) when turning a proposal into a page.

## Getting Started

In `getting-started/`, keep these three entry points distinct.

- `introduction.md` explains the connection between a URL, a route module, server data, and a React view.
- `installation.md` covers prerequisites, packages, Vite setup, and starting the development server.
- `quick-start.md` introduces the programming model in 5 to 10 minutes on a single page. Define a route,
  load a record, render it, and follow a link. Use the default store.

## Tutorial: Waypoint Essentials

Build Waypoint Outfitters, an outdoor equipment store, in `tutorial/`. Each chapter starts with the
previous chapter's app. Use this order for the eventual navigation or chapter metadata. Keep numbers
out of the filenames.

| Order | Chapter                     | File                             | What changes in the store                |
| ----- | --------------------------- | -------------------------------- | ---------------------------------------- |
| 1     | Getting Started             | `getting-started.md`             | Start the storefront.                    |
| 2     | Routes and Navigation       | `routes-and-navigation.md`       | Link the home page and catalog.          |
| 3     | Loading Data                | `loading-data.md`                | Load the product list on the server.     |
| 4     | Dynamic Routes              | `dynamic-routes.md`              | Give each product a detail page.         |
| 5     | Working with URLs           | `working-with-urls.md`           | Share a filtered catalog by URL.         |
| 6     | Updating Data               | `updating-data.md`               | Add an item to the cart.                 |
| 7     | Handling Errors             | `handling-errors.md`             | Handle a missing product or failed load. |
| 8     | Progressive Rendering       | `progressive-rendering.md`       | Stream slower product details.           |
| 9     | Reusable Components         | `reusable-components.md`         | Reuse a product card.                    |
| 10    | Authentication and Sessions | `authentication-and-sessions.md` | Remember a signed-in shopper.            |
| 11    | Forms and Validation        | `forms-and-validation.md`        | Check a shipping address.                |
| 12    | Completing an Order         | `completing-an-order.md`         | Simulate checkout with WayPal.           |
| 13    | Adding Redux                | `adding-redux.md`                | Share a preference across pages.         |
| 14    | Going to Production         | `going-to-production.md`         | Build and serve the store.               |

The tutorial app will simulate payments with a fictional provider called WayPal. Keep the exercise
self-contained so readers can place orders without a payment account.

## Guides

### `guides/routing/`

- `config-based-routing.md` defines a route tree and passes it to the Vite plugin.
- `nested-routes.md` groups child routes, shared layouts, `children`, and index routes.
- `dynamic-routes.md` covers named segments, terminal splats, and checking decoded parameters.
- `navigation-and-search.md` builds links, navigates from code, tracks pending navigation, and parses
  repeated search parameters. Apps choose validation and defaults for `params` and `search`.
- `file-based-routing.md` teaches discovery separately, mapping the same tree to `layout.tsx`, `index.tsx`,
  `[id]`, and `[...]`.

### `guides/data/`

- `loaders.md` returns records from server loaders and follows `loaderData` and `data` into the view.
- `actions.md` changes data from a route, handles the result, and distinguishes failure from a lost reply.
- `forms-and-validation.md` submits a route action with and without JavaScript, displays validation issues,
  and preserves selected text fields.
- `revalidation.md` compares automatic refresh after an action, opting out, and manual refresh.
- `progressive-rendering.md` streams promise fields and chooses where to wait with `read` or React Suspense.
- `ancestor-data.md` reads a parent route's loader data in a selector and its displayed data in a component.

### `guides/components/`

- `route-and-managed-components.md` chooses between a page and an independently loaded component, including
  caller inputs and children.
- `react-server-components.md` composes `.server.tsx` views with interactive components.
- `pending-and-error-states.md` places `Pending` and `ErrorBoundary` views and offers retry when available.

### `guides/server/`

- `middleware.md` orders application and route middleware, shares request context, and reports failures.
- `authentication-and-authorization.md` connects the app's identity provider to middleware and checks access
  before loading private data.
- `sessions-and-cookies.md` integrates application-managed sessions with the `Cookie` and `Set-Cookie` headers.
  The [notebook's demo cookie](../examples/middleware/session.ts) is unsigned and unsuitable for real sign-in.
- `responses-and-redirects.md` sets page status and headers, sends redirects, and returns native responses.
- `document-rendering.md` chooses streaming or complete HTML and sets document attributes and a script nonce.

### `guides/redux/`

- `adding-redux.md` introduces shared browser state with Redux Toolkit, registers reducers with `defineStore`,
  and combines state with loader results in `select`.
- `rtk-query.md` registers APIs, loads queries on the server, reuses the browser cache, and invalidates entries.

### `guides/typescript/`

- `configuration.md` sets up the Waypoint presets and JSX support for managed components.
- `type-inference.md` derives props, loader results, and action types from modules and optionally registers
  route patterns with `Register.routes`.
- `server-and-browser-types.md` separates environments with TypeScript project references.

### `guides/deployment/`

- `testing.md` checks application behavior with a test runner and Fetch requests to a built app.
- `production-builds.md` builds and checks the server handler and browser assets.
- `deploying-on-node.md` serves the build with the standalone server or an existing Node.js HTTP server.

## API reference

Group closely related symbols on a page under `api/`. Verify names against the
[package exports](../packages/waypoint/package.json) and [public entry point](../packages/waypoint/src/index.ts).
Leave `internal/*`, generated Vite modules, and private helper types out of the reference.

### Routes, navigation, and modules

- `routes.md` covers `defineRoutes`, `route`, `layout`, `index`, `RouteManifest`, `Params`, and optional
  augmentation of `Register` with `routes`.
- `navigation.md` covers `Link`, `LinkProps`, `useNavigate`, `useNavigation`, and `useRevalidate`.
- `route-modules.md` covers the default view, `RouteProps`, `children`, `params`, `search`, and the named
  exports `loader`, `select`, `middleware`, `actions`, `Pending`, and `ErrorBoundary`. Only routes with
  client views can declare `actions`.
- `managed-components.md` covers discovery, the default view, `ComponentProps`, JSON inputs, children, and
  optional `loader`, `select`, `Pending`, and `ErrorBoundary` exports. Keep middleware and actions on routes.
- `loaders-and-selectors.md` covers `LoaderArgs`, `SelectArgs`, `loaderData`, `data`, and the selector's `read`.
  A managed component loader returns a record and cannot set the page response.
- `route-data.md` covers `useRouteData`, `RouteData`, and `routeData` in route selectors. Both lookups
  need the ancestor module type. `routeData` and `read` come from selector arguments.
- `fallbacks.md` covers `PendingProps`, `ErrorBoundaryProps`, error messages, and optional `retry`.

### Actions, forms, and the store

- `actions.md` covers `action`, `Action`, `ActionArgs`, `ActionCall`, `ActionOptions`, `ActionResult`, and
  `ActionIssue`, including input validation, `preserve`, and `revalidate`.
- `form.md` covers `Form`, `FormProps`, `FormFields`, `FormResult`, `RouteActionCall`, and native submissions.
- `store.md` covers the default export of `store.ts`, `defineStore`, its `reducer`, `middleware`, and `apis`
  options, and `RouteState`.

### Requests and responses

- `middleware.md` covers `middleware.server.ts`, application and route `middleware`, `RequestMiddleware`,
  `RequestMiddlewareArgs`, and the application's `reportError` export with `RequestErrorReporter`.
- `request-context.md` covers `createContextKey`, `ContextKey`, `MiddlewareContext`, `RequestContext`, and
  `requestContext` for RTK Query.
- `document.md` covers the `documentRendering`, `documentAttributes`, and `documentNonce` context keys
  and `DocumentAttributes`.
- `responses.md` covers `response`, `ResponseRecord`, status and header precedence, `redirect` for internal
  paths, and native Fetch `Response` handling.

### Configuration and serving

- `typescript.md` covers `@reduxjs/waypoint/tsconfig.json`, `@reduxjs/waypoint/tsconfig.node.json`, and
  `jsxImportSource`. TypeScript selects the `jsx-runtime` and `jsx-dev-runtime` entry points.
- `vite.md` covers [`@reduxjs/waypoint-vite`](../packages/waypoint-vite/src/index.ts), `waypoint`,
  `WaypointOptions`, the choice of `routes` or `routesDir`, `componentsDir`, `store`, and `middleware`.
- `standalone-server.md` covers [`@reduxjs/waypoint-server`](../packages/waypoint-server/src/index.ts),
  `createWaypointServer`, the `waypoint-server` CLI, `HOST`, `PORT`, `WAYPOINT_OUT_DIR`, `server.mjs`, and `client/`.
- `node-adapter.md` covers [`@reduxjs/waypoint-node`](../packages/waypoint-node/src/index.ts) and
  `createNodeHandler` for adapting a Fetch handler to Node.js.

## Examples

The [examples index](./examples/index.md) is the inventory of runnable apps. Add new apps there alongside
their [repository entries](../examples/README.md). When an app needs a longer walkthrough, use its directory
name for the page under `docs/examples/` and link to the source files that demonstrate each step.
