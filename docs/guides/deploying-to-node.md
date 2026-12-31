---
title: Deploying to Node.js
description: >-
  Serve a production Redux Waypoint build with the standalone Node.js server or connect its request
  handler to an existing HTTP server.
---

Use `@reduxjs/waypoint-server` to serve a production build and its assets from one Node.js process.
If your application already has an HTTP server, you can also attach just the Waypoint request
handler.

## Run the standalone server

Use [a supported Node.js version](../getting-started/installation.md#system-requirements). Install
the server as a production dependency and build from the app root.

```sh
pnpm add @reduxjs/waypoint-server
pnpm exec vite build
pnpm exec waypoint-server
```

The CLI serves `dist/client/` at the site root and passes other requests to `dist/server.mjs`. It
listens at `http://127.0.0.1:3000/` by default. For a host that runs `pnpm start`, add the following
scripts to `package.json`.

```json
{
  "scripts": {
    "build": "vite build",
    "start": "waypoint-server"
  }
}
```

Deploy the complete [build output](./deployment.md) along with the package manifest, lockfile, and
runtime dependencies. If your host builds separately, install production dependencies in the runtime
environment and run `pnpm start` from the directory containing `dist/`.

## Configure the listening address

For example, in a container that accepts traffic on port 8080, set these environment variables in
the hosting configuration or use a shell command.

```sh
HOST=0.0.0.0 PORT=8080 WAYPOINT_OUT_DIR=dist pnpm start
```

`HOST` controls which interfaces accept connections. `PORT` is the listening port.
`WAYPOINT_OUT_DIR` resolves from the working directory. Restart the process after deploying new
assets because the server indexes files at startup. The CLI handles SIGTERM and SIGINT and allows up
to five seconds for shutdown.

## Start the server from TypeScript

Use `createWaypointServer` when you want the same asset handling but need to control when the server
starts and stops. The factory returns a Node HTTP server. Pass the app root and output directory if
they differ from the defaults.

```ts title="start.server.ts"
import { createWaypointServer } from '@reduxjs/waypoint-server'

const server = await createWaypointServer(process.cwd(), 'dist')
server.listen(3000, '127.0.0.1')
```

In an ESM project on the supported Node versions, run `node start.server.ts` after building.

The factory awaits [`startup`](./server-entry.md#start-background-work) before returning. To wait
for cleanup, use `server.close(callback)` or `await server[Symbol.asyncDispose]()`. The CLI handles
process signals and enforces the five-second deadline. When calling the factory yourself, you own
signal handling and the shutdown deadline.

## Use an existing HTTP server

Install the Node adapter in the application.

```sh
pnpm add @reduxjs/waypoint-node
```

Pass the built Fetch handler to `createNodeHandler`. It returns a request listener for Node HTTP or
HTTPS servers. The handler includes your
[`fetch` export](./server-entry.md#choose-which-requests-reach-waypoint). Importing or calling it
never invokes `startup`.

```ts title="http.server.ts" group="node"
import { createNodeHandler } from '@reduxjs/waypoint-node'
import { createServer } from 'node:http'
import handleRequest from './dist/server.mjs'

const waypoint = createNodeHandler(handleRequest)

createServer((request, response) => {
  if (request.url === '/health') {
    response.end('OK')
    return
  }

  waypoint(request, response)
}).listen(3000, '127.0.0.1')
```

The generated JavaScript entry has no declaration file. Add `build.server.d.ts` to the `include`
list in `tsconfig.node.json` to type the import before the first build.

```ts title="build.server.d.ts" group="node"
declare module '*/dist/server.mjs' {
  export default function handleRequest(request: Request): Promise<Response>
}
```

Run `node http.server.ts` after the build. The adapter streams the request and response. It doesn't
serve assets. Configure your HTTP server or reverse proxy to serve files from `dist/client/` first
and send remaining requests to Waypoint. Preserve request methods, cookies, and response headers and
allow streaming through the proxy.

If your server entry exports `startup`, the build also exports it by name from `dist/server.mjs`. A
custom host can import it, call `await startup({ server, signal: controller.signal })` with its own
HTTP server and `AbortController` before listening, and keep the returned cleanup function. Abort
the controller when shutdown starts, drain requests, then await cleanup if provided. To have
Waypoint manage those steps, use `createWaypointServer`.
