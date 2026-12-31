---
title: API reference
description: >-
  Find the Redux Waypoint components, hooks, types, and server utilities for common tasks, with
  links to each package’s public exports.
sidebar:
  label: API Reference
---

:::caution[Work in progress]
This API reference is incomplete. See the [guides](../guides/index.md) for usage examples.
:::

Use the package name in your imports. Each package link opens its public entry point in the
repository.

## Application code

[`@reduxjs/waypoint`](../../packages/waypoint/src/index.ts) exports the functions, components,
hooks, and types used by a Waypoint application.

| Task                                                                           | Start with                                                 |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| [Declare routes](../guides/routing.md)                                         | `defineRoutes`, `route`, `layout`, `index`                 |
| [Serve JSON or a file](../guides/api-routes.md)                                | `loader`, `Route.LoaderArgs`, `response`, `Response`       |
| [Navigate](../guides/navigation.md)                                            | `Link`, `useNavigate`, `useNavigation`                     |
| [Refresh the current page](../guides/revalidation.md)                          | `useRevalidate`                                            |
| [Search or filter by URL](../guides/parameters.md)                             | `Form` with `method="get"`                                 |
| [Read an enclosing route](../guides/parent-route-data.md)                      | `useRouteData`, `RouteData`                                |
| [Submit changes](../guides/actions.md)                                         | `action`, `useAction`, `ActionResult`                      |
| [Validate a form](../guides/forms-and-validation.md)                           | `Form`, `FormResult`, `ActionIssue`                        |
| [Set a page's status or send a redirect](../guides/responses-and-redirects.md) | `response`, `redirect`                                     |
| [Use cookies](../guides/cookies.md)                                            | `createCookie`, `Cookie`, `CookieOptions`                  |
| [Share values during a request](../guides/server.md)                           | `createContextKey`, `RequestMiddleware`, `requestContext`  |
| [Configure the HTML document](../guides/document-rendering.md)                 | `documentRendering`, `documentAttributes`, `documentNonce` |
| [Configure Redux](../guides/redux.md)                                          | `defineStore`, `RouteState`                                |

## Exports you write

A [page or layout](../guides/routing.md) exports its component as the default. It can also export
[`loader`, `select`](../guides/data.md),
[`Pending`, `ErrorBoundary`](../guides/pending-and-errors.md), and `middleware`. Routes with a
client view can export `actions`. Use [`Route.Props`](../guides/type-inference.md) to infer the
component's props. An optional [`routeId`](../guides/parent-route-data.md) lets descendants read the
route's data by name.

An [API route](../guides/api-routes.md) exports a `loader` and optional `middleware`. Use
`Route.LoaderArgs`, `Route.Middleware`, and `Route.MiddlewareArgs` in the module. It accepts GET and
HEAD and returns JSON by default. Return `response(record, options)` to customize the status and
headers, or return or throw a native `Response` to supply the entire response.

A [managed component](../guides/components.md) pairs its default export with one or more of
`loader`, `select`, `Pending`, and `ErrorBoundary`. Export `Inputs` to describe what callers pass in
JSX. `Component.Props` includes those fields and the data Waypoint supplies.

## Build and server packages

- [`@reduxjs/waypoint-vite`](../../packages/waypoint-vite/src/index.ts) exports the `waypoint`
  plugin and `WaypointOptions`. See
  [how the plugin chooses routes](#how-the-vite-plugin-chooses-routes).
- [`@reduxjs/waypoint-server`](../../packages/waypoint-server/src/index.ts) exports
  `createWaypointServer`, [`Server.Startup` and `Server.Fetch`](../guides/server-entry.md) and
  provides the [`waypoint-server` CLI](../../packages/waypoint-server/src/cli.ts).
- [`@reduxjs/waypoint-node`](../../packages/waypoint-node/src/index.ts) exports `createNodeHandler`
  for Node.js HTTP and HTTPS servers. See [Deploying to Node.js](../guides/deploying-to-node.md).
- [`@reduxjs/waypoint-cloudflare`](../../packages/waypoint-cloudflare/src/index.ts) exports
  `cloudflare` and `CloudflareOptions` for
  [Cloudflare Workers](../guides/deploying-to-cloudflare-workers.md).

See [TypeScript](../guides/typescript.md) for the presets in `@reduxjs/waypoint`.

## How the Vite plugin chooses routes

Call `waypoint()` in [your Vite configuration](../getting-started/installation.md#configure-vite).
The plugin uses the first applicable source below. You can supply either `routes` or `routesDir`.
Supplying both is an error.

1. **`waypoint({ routes })`** uses the manifest you supply. For example, if your configuration lives
   in `src/pages.ts`, add `import { routes } from './src/pages'` to `vite.config.ts` and pass
   `routes` to the plugin.
2. **`waypoint({ routesDir: 'pages' })`** selects
   [file-based routing](../guides/file-based-routing.md) in `pages/`, even if a route configuration
   file exists.
3. **`routes.ts` or `routes.js`** at the Vite root supplies the named `routes` export created with
   [`defineRoutes`](../guides/routing.md#configure-routes). If both files exist or the configuration
   is invalid, Waypoint reports an error.
4. **`routes/`** supplies file-based routes when neither configuration file exists.

Relative route module filenames and `routesDir` resolve from the Vite root, even when you import a
manifest from another directory.
