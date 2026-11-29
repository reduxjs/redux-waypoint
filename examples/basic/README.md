# Basic document rendering

From the repository root, build the example and its workspace dependencies, then start it:

```sh
pnpm install
pnpm --filter waypoint-example-basic... build
pnpm --filter waypoint-example-basic start
```

The example bundles `app.ts` as `dist/server.mjs`. Its default export takes a
`Request` and returns a `Response`. The `waypoint-server` CLI serves this handler.

Open [the example](http://127.0.0.1:3000) and follow the links to
`/projects/42` or `/projects/caf%C3%A9`. Each request renders a complete HTML
document. The projects layout stays in the route chain, and its child receives
the decoded project ID. Set `HOST` or `PORT` to change the listening address.
