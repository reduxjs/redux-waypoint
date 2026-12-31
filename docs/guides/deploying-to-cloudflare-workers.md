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

Place `cloudflare` after `waypoint()` and choose a Worker name for your account.

```ts title="vite.config.ts"
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint(), cloudflare({ name: 'my-waypoint-app' })],
})
```

The adapter runs at build time after Vite finishes all three environments. The generated Worker
calls the existing Fetch handler. Use APIs available in Workers. The adapter enables Node.js
compatibility and defaults to compatibility date `2026-12-08`. It doesn't provision resources or
pass service bindings to your loaders.

The [server entry](./server-entry.md) can export `fetch` to handle requests before Waypoint
middleware. Workers don't have a persistent Node HTTP server, so the adapter rejects `startup`.
Initialize resources on demand in your Worker instead.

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

Reuse the preview name to update it. Build again in the normal production mode before a production
deployment.
