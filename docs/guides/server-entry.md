---
title: Customizing the Server
description: >-
  Start background work, share resources across requests, handle requests outside Waypoint, and
  attach connection listeners to the Node.js server.
---

Add `server.ts` beside `routes.ts` at the Vite root to start work before the first request or choose
which requests reach Waypoint. Both named exports are optional.

- Export `startup` to initialize a resource once per application instance.
- Export `fetch` to answer a request yourself or pass it to Waypoint.

Waypoint also recognizes `server.js`. Keep just one file, or choose a filename with
`waypoint({ server: './src/host.ts' })` in `vite.config.ts`. The entry runs only on the server. For
TypeScript, install `@reduxjs/waypoint-server` for the types and include the file in your
[Node project](./typescript.md#server-and-browser-types). For a
[Cloudflare Worker](./deploying-to-cloudflare-workers.md#use-a-durable-object), use the Worker's
generated types instead.

## Start background work

Suppose `startMonitor` connects to a database and starts polling for readings. Put that code in
`telemetry.server.ts`. Have it stop polling when the signal aborts and return a monitor whose
`close()` releases the connection.

<!-- typecheck
```ts title="telemetry.server.ts" group="monitor"
export declare function startMonitor(options: { signal: AbortSignal }): Promise<{ close(): Promise<void> }>
```
-->

```ts title="server.ts" group="monitor"
import type { Server } from '@reduxjs/waypoint-server'

import { startMonitor } from './telemetry.server'

export const startup: Server.Startup = async ({ signal }) => {
  const monitor = await startMonitor({ signal })

  return async () => {
    await monitor.close()
  }
}
```

The standalone Node.js server and Vite's HTTP development server await `startup` before listening,
even if nobody visits the site. If initialization throws or rejects, Waypoint aborts the signal and
startup fails. Release any partially acquired resources on abort or in a `catch` block. Builds, type
generation, and browser code never run `startup`.

To share readings, export a function such as `latestReading()` from `telemetry.server.ts`. Loaders,
actions, middleware, and the server entry all see the same copy of that module in the application.
Keep user-specific data in [request context](./server.md#share-a-value-for-one-request).

Each process or replica starts its own monitor. Three replicas poll three times. If a task must run
only once across a deployment, coordinate it outside the app or run a dedicated worker. Multiple
servers that import the same build in one Node process also share Node's module cache.

## Stop work and release resources

1. When shutdown begins, Waypoint aborts `signal`. Stop scheduling work and close long-lived
   connections so requests can finish.
2. After active responses drain, Waypoint calls your returned cleanup function once and awaits it.
   You can return nothing if there's nothing left to release. There is no `shutdown` export.

The `waypoint-server` CLI gives the entire sequence five seconds after SIGINT or SIGTERM. It exits
with a failure status if the deadline expires, even if cleanup is still pending.

During development, editing the entry or one of its dependencies replaces the running instance. New
application requests wait for the old instance to finish cleanup and the replacement to start. Vite
also waits for cleanup on a full restart. Ordinary page edits can hot reload without restarting the
monitor. To check this, log a message at startup and another in cleanup, run `pnpm exec vite`, and
edit the monitor before opening a browser.

## Choose which requests reach Waypoint

Use `fetch` to keep an existing API under `/legacy/` while moving other URLs into Waypoint. In this
example, `app` is an existing application that accepts Web requests.

<!-- typecheck
```ts title="legacy-api.server.ts" group="legacy"
export declare const app: { fetch(request: Request): Response | Promise<Response> }
```
-->

```ts title="server.ts" group="legacy"
import type { Server } from '@reduxjs/waypoint-server'

import { app } from './legacy-api.server'

export const fetch: Server.Fetch = (request, waypoint) => {
  const url = new URL(request.url)

  if (url.pathname.startsWith('/legacy/')) return app.fetch(request)

  if (url.pathname === '/old-reports') {
    url.pathname = '/reports'
    return waypoint(new Request(url, request))
  }

  return waypoint(request)
}
```

Return a Web `Response` or a promise for one. Calling `waypoint(request)` runs the normal handler,
including application middleware and any matching route middleware. Give it the original request or
a new one. Leave the body unread if you want the handler to consume it.

Use [middleware](./server.md) for checks and response changes inside Waypoint. A direct response
from `fetch` skips **all** Waypoint middleware. The legacy API is responsible for its own
authentication, authorization, and cross-origin policy. Without a `fetch` export, requests go
straight to Waypoint.

Static assets take precedence. The Node server checks `dist/client/` first, Vite handles its own
files and development endpoints first, and Cloudflare serves matching assets first by default. For
example, a public `logo.svg` bypasses the hook even when a route has the same URL. A custom host
decides which requests it sends to the
[built handler](./deploying-to-node.md#use-an-existing-http-server).

## Listen for connections and upgrades

The `server` argument is the Node HTTP server that will listen for requests. Attach listeners at
startup and remove those same listeners during cleanup. Here `handleConnection` records connections
and `handleUpgrade` accepts a WebSocket for a single path.

<!-- typecheck
```ts title="sockets.server.ts" group="sockets"
import type { IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'

export declare function handleConnection(socket: Socket): void
export declare function handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void
```
-->

```ts title="server.ts" group="sockets"
import type { Server } from '@reduxjs/waypoint-server'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

import { handleConnection, handleUpgrade } from './sockets.server'

export const startup: Server.Startup = ({ server }) => {
  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    if (request.url === '/live') handleUpgrade(request, socket, head)
  }

  server.on('connection', handleConnection)
  server.on('upgrade', upgrade)

  return () => {
    server.off('connection', handleConnection)
    server.off('upgrade', upgrade)
  }
}
```

Leave unrelated upgrades alone so Vite can use its own WebSocket for hot updates. Authenticate
upgrades in your handler. Track the connections you accept and close them on abort. Removing a
listener doesn't close existing sockets. Let the host call `listen()` and `close()`.

## Choose a host

- [Standalone Node.js](./deploying-to-node.md) and Vite's built-in HTTP development server support
  both exports. For a production build with `startup`, use `waypoint-server` instead of Vite
  preview. Vite middleware mode and its HTTPS server don't provide the required HTTP server for
  `startup`.
- [Cloudflare Workers](./deploying-to-cloudflare-workers.md) run `fetch` in workerd during
  development and in the deployed Worker. The adapter rejects `startup`. Initialize resources on
  demand in the Worker.
- [Custom Node servers](./deploying-to-node.md#use-an-existing-http-server) control their own
  lifecycle. Importing the built handler alone doesn't start background work.
