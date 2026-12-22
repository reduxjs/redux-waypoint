---
title: Production Builds
description: >-
  Build your Redux Waypoint app for production with Vite. See which files belong on the server and
  which assets to serve to browsers.
---

A production Waypoint application needs a server to handle requests and a place to serve browser
assets. The Waypoint Vite plugin builds both from the same route configuration.

## Build the application

With `waypoint()` in [your Vite configuration](./routing.md#configure-routes), run these commands
from the app directory. TypeScript uses the `waypoint.d.ts` you committed with your app. If you
added routes or managed components without running the dev server,
[update the declarations](./typescript.md#work-without-the-dev-server) first.

```sh
pnpm exec tsc -b
pnpm exec vite build
```

TypeScript checks the application and its server project. Vite builds the client, React Server
Components, and HTML renderer. The default output looks like this.

```text
dist/
  package.json
  server.mjs
  rsc/
  ssr/
  client/
```

- `server.mjs` default-exports a Fetch handler. Pass it a `Request` and await the `Response`.
- `rsc/` and `ssr/` contain the server code the handler imports. Keep the generated files and
  `package.json` together so the relative imports and module format still work.
- `client/` contains the public assets, including the JavaScript that hydrates the page. Serve its
  contents at the site root. Keep the rest of the build private.

A static file host alone can't execute loaders, actions, or server rendering.

## Try the production output locally

```sh
pnpm add @reduxjs/waypoint-server
pnpm exec waypoint-server
```

Open `http://127.0.0.1:3000/`. Reload a nested URL directly, then follow a link and try an
interactive control. If HTML appears but clicks don't work, check that the browser can load the
generated JavaScript and that the assets came from the same build as the server.

To inspect a response without relying on hydration, run these in another terminal. Substitute one of
your routes for `/`.

```sh
curl -i http://127.0.0.1:3000/
curl -I http://127.0.0.1:3000/
```

The first request includes the HTML. The second runs the route loaders and returns headers without a
body. See [Testing](./testing.md) for automated checks.

## Change the output directory

```ts title="vite.config.ts"
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint()],
  build: { outDir: 'build' },
})
```

The standalone server looks in `dist/` by default. For this configuration, run
`WAYPOINT_OUT_DIR=build pnpm exec waypoint-server` from the app root.

## Choose a host

- [Node.js](./deploying-to-node.md) can serve the whole build with the standalone CLI or attach the
  Fetch handler to an existing HTTP server.
- [Cloudflare Workers](./deploying-to-cloudflare-workers.md) uses an additional Vite plugin to
  package the build and public assets for the Cloudflare CLI.
