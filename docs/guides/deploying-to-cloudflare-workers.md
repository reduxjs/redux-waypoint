---
title: Deploying to Cloudflare Workers
description: >-
  Package a Redux Waypoint app for Cloudflare Workers, serve static assets, and check the production
  build before deploying it.
---

The Waypoint Cloudflare adapter packages the production server as a Worker and the client build as
Workers Static Assets. Use it when you want Cloudflare to serve matching files first and pass other
requests to Waypoint.

## Add the adapter

Install the build plugin in your application. Install the
[Cloudflare CLI](https://developers.cloudflare.com/cf/get-started/) if you don't already have `cf`.

```sh
pnpm add -D @reduxjs/waypoint-cloudflare
pnpm add --global cf@latest
```

If pnpm reports an ignored build script for `workerd`, you can use the platform binary without
running the install script. Add the following to `pnpm-workspace.yaml` and rerun `pnpm install`.

```yaml
permissions:
  workerd:
    build: false
```

Place `cloudflare` after `waypoint()` and choose a Worker name for your account.

```ts title="vite.config.ts"
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint(), cloudflare({ name: 'my-waypoint-app' })],
})
```

Run `pnpm exec vite` to serve the app locally in workerd. The adapter uses Cloudflare's Vite plugin
to run the server entry, React Server Components and HTML rendering in one Worker. Vite handles hot
updates. Local development uses temporary storage and disables remote bindings.

The adapter enables Node.js compatibility and defaults to compatibility date `2026-12-08`. The
[server entry](./server-entry.md) can export `fetch` to handle requests before Waypoint middleware.
Workers don't have a persistent Node HTTP server, so the adapter rejects `startup`. Initialize
resources on demand in the Worker.

## Use a Durable Object

The Waypoint website shares cursors between visitors to its homepage. The Worker accepts WebSocket
upgrades at `/cursors/home` and sends them to a single Durable Object named `home`. The
[room](../../website/app/cursors/room.server.ts) keeps each visitor's position and emoji attached to
its socket so it can recover them when it wakes from hibernation.

Declare the class in the adapter's `exports` option.

```ts title="vite.config.ts"
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    waypoint(),
    cloudflare({
      name: 'my-waypoint-app',
      exports: { CursorRoom: { type: 'durable-object', storage: 'sqlite' } },
    }),
  ],
})
```

Export the class from the [server entry](./server-entry.md). You can define it there or re-export it
from another module. The generated Worker exposes the configured classes and reports missing exports
at build time. Other server helpers stay private.

The website's [server.ts](../../website/app/server.ts) checks the method, upgrade header and
[allowed origins](../../website/app/cursors/messages.server.ts) before it opens the room. For your
own app, use your own site and preview origins.

<!-- typecheck
```ts title="cursors/room.server.ts" group="cursor"
export declare class CursorRoom {}
```
```ts title="cursors/messages.server.ts" group="cursor"
export declare function allowedOrigin(url: URL, origin: string | null): boolean
```
```ts title="workers.server.d.ts" group="cursor"
declare module 'cloudflare:workers' {
  export const exports: {
    CursorRoom: { getByName(name: string): { fetch(request: Request): Promise<Response> } }
  }
}
```
-->

```ts title="server.ts" group="cursor"
import type { Server } from '@reduxjs/waypoint-server'

import { exports as ctx } from 'cloudflare:workers'

import { allowedOrigin } from './cursors/messages.server'

export { CursorRoom } from './cursors/room.server'

export const fetch: Server.Fetch = (request, waypoint) => {
  const url = new URL(request.url)
  if (url.pathname !== '/cursors/home') return waypoint(request)

  if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426 })
  }

  if (!allowedOrigin(url, request.headers.get('Origin'))) return new Response(null, { status: 403 })

  return ctx.CursorRoom.getByName('home').fetch(request)
}
```

Here `ctx` is the current Worker's exported bindings. Returning the room's response directly
preserves its status of 101 and the attached WebSocket. Requests to other paths go through Waypoint
middleware and routing as usual.

For TypeScript, install `cf` locally and point
[cloudflare.config.ts](../../website/app/cloudflare.config.ts) at `server.ts` with the same export
settings. Vite generates the binding types in `.cloudflare/types` on startup. Run
`pnpm exec cf workers types` to generate them separately. Check the server entry and the generated
types in a [Worker project](../../website/app/tsconfig.worker.json) to keep Worker globals out of
the browser and Node projects. The
[adapter README](../../packages/waypoint-cloudflare/README.md#use-a-durable-object-from-serverts)
includes a complete counter example and the TypeScript configuration.

If you also build for Node, use `waypoint({ server: false })` and omit `cloudflare()` in that build
to skip the Worker entry. To run initialization code on Node, select a different entry with
`waypoint({ server: './node.ts' })`.

## Build and inspect the package

```sh
pnpm exec vite build
cd dist
cf deploy --prebuilt --dry-run
```

The adapter writes `.cloudflare/output/v1/` **inside the build directory**. Run the CLI there,
including when you change Vite's `build.outDir`. If you copy the build between CI jobs, include the
hidden directory. The
[prebuilt deployment](https://developers.cloudflare.com/cf/projects/#deploy-a-prebuilt-build) uses
that output without rebuilding. Review the target Worker and asset configuration before publishing.

## Publish the build

From the same output directory, sign in to the account that should own the Worker and deploy.

```sh
cf auth login
cf auth whoami
cf deploy --prebuilt
```

Open the deployed URL. Check a direct visit to a nested route and a client-side navigation. A
matching static file takes precedence over a Waypoint route at the same URL.

## Add a domain or another static site

For a custom hostname, set `domains`. You can also mount another build, such as a documentation
site, under its own URL prefix.

```ts title="vite.config.ts"
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [
    waypoint(),
    cloudflare({
      name: 'my-waypoint-app',
      domains: ['app.example.com'],
      staticAssets: { docs: '../docs/dist' },
      preview: mode === 'preview',
      previewUrls: true,
    }),
  ],
}))
```

A custom domain disables the default `workers.dev` hostname. Build the second site first with a base
URL of `/docs/`. Mount paths resolve from the Vite root and each key is one URL segment. An existing
`client/docs` path would conflict with the mount and fail the build.

## Deploy a preview

With the mode-based configuration above, run this from the application root. Preview builds omit
production domains. Enable `previewUrls` on the parent Worker when using custom domains.

```sh
pnpm exec vite build --mode preview
cd dist
cf previews deploy --prebuilt --preview-name review
```

Cloudflare gives each preview its own
[Durable Object namespace](https://developers.cloudflare.com/workers/previews/resources/). Use the
same export declaration and look up the class through `cloudflare:workers` in each build. A binding
targeting the production Worker would send preview requests to production.

Reuse the preview name to update it. Build again in the normal production mode before a production
deployment.
