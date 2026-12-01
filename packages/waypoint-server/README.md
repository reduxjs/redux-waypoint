# @reduxjs/waypoint-server

Requires Node.js 24.x starting at 24.20.0, or Node.js 26.0.0 and later.

Serve a built Waypoint application from its directory:

```sh
pnpm dlx @reduxjs/waypoint-server
```

With the package installed locally, run `pnpm exec waypoint-server`. The runner
loads `dist/server.mjs` relative to the current working directory. Its default
export must accept a Fetch `Request` and return a `Response` or a promise for one.

The runner serves public files from `dist/client/` and passes document requests to the handler. Deploy the built `dist/` directory together. A custom host can serve the same client files at the corresponding URLs and forward document requests to the Fetch entry.

The CLI listens on `127.0.0.1:3000`. Set `HOST` and `PORT` to override the
listening address. A port of `0` requests an available port.

To manage the server's lifecycle in your own process:

```ts
import { createWaypointServer } from '@reduxjs/waypoint-server'

const server = await createWaypointServer('./my-built-app')
server.listen(3000)
// Call server.close() to shut down.
```
