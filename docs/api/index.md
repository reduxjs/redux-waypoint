---
title: API reference
sidebar:
  label: API Reference
---

Use the package name in your imports. Each package link opens its public entry point in the repository.

## Application code

[`@reduxjs/waypoint`](../../packages/waypoint/src/index.ts) exports the functions, components, hooks, and
types used by a Waypoint application.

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

The default export of a [route module](../../examples/forms/routes/contact.tsx) is the page or layout
component. It can also export `loader`, `select`, `Pending`, `ErrorBoundary`, and `middleware`. Routes
with a client view can export `actions`. Use `RouteProps` to infer the component's props.

A [managed component](../../examples/managed-components/components/ProductCard.tsx) pairs its default export
with one or more of `loader`, `select`, `Pending`, and `ErrorBoundary`. Use `ComponentProps` to describe its
caller inputs and infer the data Waypoint supplies.

## Build and server packages

- [`@reduxjs/waypoint-vite`](../../packages/waypoint-vite/src/index.ts) exports the `waypoint` plugin and
  `WaypointOptions`.
- [`@reduxjs/waypoint-server`](../../packages/waypoint-server/src/index.ts) exports `createWaypointServer`
  and provides the [`waypoint-server` CLI](../../packages/waypoint-server/src/cli.ts).
- [`@reduxjs/waypoint-node`](../../packages/waypoint-node/src/index.ts) exports `createNodeHandler` for
  Node.js HTTP and HTTPS servers.

See [TypeScript](../guides/typescript.md) for the presets in `@reduxjs/waypoint`.
