---
title: Testing and deployment
sidebar:
  label: Development and Deployment
---

Follow the [todo app's scripts](../../../examples/basic/package.json) from `vite build` to `waypoint-server`.
The build produces a Fetch handler in `dist/server.mjs` and browser assets in `dist/client/`.

- **Check the production build.** The repository's [example smoke tests](../../../test/examples.smoke.ts)
  request a page from each built app and check the rendered HTML for sample data.
- **Serve the build on Node.js.** The [standalone server](../../../packages/waypoint-server/README.md)
  serves both the application and its assets.
- **Use an existing Node.js server.** The [Node adapter](../../../packages/waypoint-node/README.md)
  turns a Fetch handler into an HTTP request listener. Your server handles the assets.

[All guides](../index.md)
