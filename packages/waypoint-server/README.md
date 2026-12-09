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

For a custom Vite `build.outDir`, set `WAYPOINT_OUT_DIR` to the build directory containing `server.mjs` and `client/`. Relative paths resolve from the current working directory. For example, run `WAYPOINT_OUT_DIR=build/web pnpm exec waypoint-server` for a build in `build/web/`.

The CLI listens on `127.0.0.1:3000`. Set `HOST` and `PORT` to override the
listening address. An empty `PORT` uses 3000. A port of `0` requests an available port.

The CLI handles `SIGTERM` and `SIGINT` by closing its listener and giving active responses up to five seconds to finish streaming. It exits with status 0 after draining, or status 1 if the deadline expires. In a container, run the CLI directly with an exec-form entrypoint so it receives the signal as PID 1.

To manage the server's lifecycle in your own process:

```ts
import { createWaypointServer } from '@reduxjs/waypoint-server'

// The first argument is the application root. The optional second argument is Vite's outDir.
const server = await createWaypointServer('./my-built-app', 'build/web')
server.listen(3000)
// Call server.close() to shut down.
```
