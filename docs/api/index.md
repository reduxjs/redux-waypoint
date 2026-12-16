---
title: API reference
sidebar:
  label: API Reference
---

Use the package name in your imports. Each package link opens its public entry point in the
repository.

## Application code

[`@reduxjs/waypoint`](../../packages/waypoint/src/index.ts) exports the functions, components,
hooks, and types used by a Waypoint application.

| Task                                   | Start with                                                  |
| -------------------------------------- | ----------------------------------------------------------- |
| Declare routes                         | `defineRoutes`, `route`, `layout`, `index`                  |
| Navigate and refresh                   | `Link`, `useNavigate`, `useNavigation`, `useRevalidate`     |
| Search or filter by URL                | `Form` with `method="get"`                                  |
| Read an enclosing route                | `useRouteData`, `RouteData`                                 |
| Submit changes                         | `action`, `useAction`, `Form`, `ActionResult`, `FormResult` |
| Set a page's status or send a redirect | `response`, `redirect`                                      |
| [Use cookies](../guides/cookies.md)    | `createCookie`, `Cookie`, `CookieOptions`                   |
| Share values during a request          | `createContextKey`, `RequestMiddleware`, `requestContext`   |
| Configure the HTML document            | `documentRendering`, `documentAttributes`, `documentNonce`  |
| Configure Redux                        | `defineStore`, `RouteState`                                 |

## Exports you write

The default export of a [route module](../../examples/forms/routes/contact.tsx) is the page or
layout component. It can also export `loader`, `select`, `Pending`, `ErrorBoundary`, and
`middleware`. Routes with a client view can export `actions`. Use `RouteProps` to infer the
component's props.

A [managed component](../../examples/managed-components/components/ProductCard.tsx) pairs its
default export with one or more of `loader`, `select`, `Pending`, and `ErrorBoundary`. Use
`ComponentProps` to describe its caller inputs and infer the data Waypoint supplies.

## Build and server packages

- [`@reduxjs/waypoint-vite`](../../packages/waypoint-vite/src/index.ts) exports the `waypoint`
  plugin and `WaypointOptions`. See
  [how the plugin chooses routes](#how-the-vite-plugin-chooses-routes).
- [`@reduxjs/waypoint-server`](../../packages/waypoint-server/src/index.ts) exports
  `createWaypointServer` and provides the
  [`waypoint-server` CLI](../../packages/waypoint-server/src/cli.ts).
- [`@reduxjs/waypoint-node`](../../packages/waypoint-node/src/index.ts) exports `createNodeHandler`
  for Node.js HTTP and HTTPS servers.

See [TypeScript](../guides/typescript.md) for the presets in `@reduxjs/waypoint`.

## How the Vite plugin chooses routes

Call `waypoint()` in [your Vite configuration](../getting-started/installation.md#configure-vite).
The plugin uses the first applicable source below. You can supply either `routes` or `routesDir`.
Supplying both is an error.

1. **`waypoint({ routes })`** uses the manifest you supply. For example, if your configuration lives
   in `src/pages.ts`, add `import { routes } from './src/pages'` to `vite.config.ts` and pass
   `routes` to the plugin.
2. **`waypoint({ routesDir: 'pages' })`** selects
   [file-based routing](../guides/routing.md#file-based-routing) in `pages/`, even if a route
   configuration file exists.
3. **`routes.ts` or `routes.js`** at the Vite root supplies the named `routes` export created with
   [`defineRoutes`](../guides/routing.md#configure-routes). If both files exist or the configuration
   is invalid, Waypoint reports an error.
4. **`routes/`** supplies file-based routes when neither configuration file exists.

Relative route module filenames and `routesDir` resolve from the Vite root, even when you import a
manifest from another directory.
