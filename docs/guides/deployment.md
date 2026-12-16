---
title: Testing and deployment
sidebar:
  label: Development and Deployment
  order: 7
---

Follow the [todo app's scripts](../../examples/basic/package.json) from `vite build` to
`waypoint-server`. The build produces a Fetch handler in `dist/server.mjs` and browser assets in
`dist/client/`.

- **Check the production build.** The repository's
  [example smoke tests](../../test/examples.smoke.ts) request a page from each built app and check
  the rendered HTML for sample data.
- **Serve the build on Node.js.** The [standalone server](../../packages/waypoint-server/README.md)
  serves both the application and its assets.
- **Use an existing Node.js server.** The [Node adapter](../../packages/waypoint-node/README.md)
  turns a Fetch handler into an HTTP request listener. Your server handles the assets.
- **Deploy to Cloudflare Workers.** Add the
  [Cloudflare adapter](../../packages/waypoint-cloudflare/README.md) after `waypoint()` in your Vite
  plugins. Run `vite build`, then `cf deploy --prebuilt` from `dist/`. Cloudflare serves matching
  static assets first and sends remaining requests to the Waypoint Fetch handler.

[All guides](./index.md)
