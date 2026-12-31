# @reduxjs/waypoint-cloudflare 🧭

The Cloudflare adapter packages a Redux Waypoint app for Workers and Workers Static Assets. Install
`@reduxjs/waypoint-cloudflare` as a development dependency alongside `@reduxjs/waypoint-vite`.

```ts
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint(), cloudflare({ name: 'my-waypoint-app' })],
})
```

Run your usual Vite build. In the build output directory (`dist/` by default), run
`cf deploy --prebuilt --dry-run` to check the package with the Cloudflare CLI. Run
`cf deploy --prebuilt` from that directory to publish it.

The plugin runs after Vite finishes the client, RSC and SSR builds. It writes Cloudflare Build Output v1
under `.cloudflare/output/v1/` in the build directory. The Worker imports the existing Fetch handler
and keeps Vite's module boundaries. Only the client directory and explicitly mounted static directories
are served as public files. Requests without a matching asset reach Waypoint.

## Use a Durable Object from server.ts

The [Waypoint website](../../website/app/server.ts) sends WebSocket upgrades to a
[room](../../website/app/cursors/room.server.ts) and delegates all other requests to Waypoint.
For a smaller example, add a counter at `/count` to an existing Waypoint app.

Share the Worker settings between Vite and Cloudflare's type generator.

```ts
// worker.config.ts
export const worker = {
  name: 'my-waypoint-app',
  compatibilityDate: '2026-12-08',
  exports: { Counter: { type: 'durable-object', storage: 'sqlite' } },
} as const
```

```ts
// vite.config.ts
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { worker } from './worker.config'

export default defineConfig({
  plugins: [waypoint(), cloudflare(worker)],
})
```

```ts
// server.ts
import type { Server } from '@reduxjs/waypoint-server'

import { DurableObject, exports as ctx } from 'cloudflare:workers'

export class Counter extends DurableObject {
  async fetch() {
    const count = ((await this.ctx.storage.get<number>('count')) ?? 0) + 1
    await this.ctx.storage.put('count', count)
    return Response.json({ count })
  }
}

export const fetch: Server.Fetch = (request, waypoint) => {
  if (new URL(request.url).pathname === '/count') {
    return ctx.Counter.getByName('visits').fetch(request)
  }

  return waypoint(request)
}
```

Run `pnpm exec vite` and refresh `/count` twice. The same local object answers both requests.
Cloudflare's Vite plugin runs RSC and SSR in one local Worker, handles upgrades and hot reload,
and discards local state when you stop Vite. Remote bindings are disabled. Use `fetch` for request
handling. Workers cannot run the Node `startup` hook.

The adapter re-exports the Durable Object classes named in `exports` from the Waypoint server entry.
You can also re-export a class from another module there. A missing export fails the build.
An app that also targets Node can use `waypoint({ server: false })` without the Cloudflare plugin
for its Node build to skip the Worker-specific entry.

### Generate Worker types

Install `cf` and `@reduxjs/waypoint-server` in the app for their types. Point the
[Cloudflare configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/)
at the same server module so TypeScript knows about `ctx.Counter`.

```ts
// cloudflare.config.ts
import { defineConfig } from 'cf/config'

import * as entrypoint from './server.ts' with { type: 'cf-worker' }
import { worker } from './worker.config.ts'

export default defineConfig({ worker: { ...worker, entrypoint } })
```

Keep the generated globals in a separate TypeScript project. Exclude `server.ts` and
`cloudflare.config.ts` from the browser and Node projects. Put this in `tsconfig.worker.json`.

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "types": [],
    "strict": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true,
    "noEmit": true
  },
  "include": ["server.ts", "cloudflare.config.ts", ".cloudflare/types"]
}
```

Vite generates the types on startup. With the server stopped, run
`pnpm exec cf workers types` followed by `pnpm exec tsc -p tsconfig.worker.json`.
Ignore `.cloudflare/` in Git.

## Custom Worker entry point

If you need control over the Worker's default export, set `entrypoint: 'worker.ts'` in
`cloudflare({ ...worker, entrypoint: 'worker.ts' })`. The path is relative to the Vite root.
Export configured classes from that module and point Cloudflare type generation at it.
For example, move `Counter` to `counter.ts` and replace the server hook above with this entry.

```ts
// worker.ts
import handleRequest from '@reduxjs/waypoint-cloudflare/handler'

export { Counter } from './counter'

export default {
  fetch(request, _env, ctx) {
    if (new URL(request.url).pathname === '/count') {
      return ctx.exports.Counter.getByName('visits').fetch(request)
    }

    return handleRequest(request)
  },
} satisfies ExportedHandler
```

The adapter links `@reduxjs/waypoint-cloudflare/handler` to the Waypoint handler in Vite
development and in the built Worker. Pass only the request. The production build compiles
the custom module in the `cloudflare` environment and preserves its named exports.

## Worker Previews

Build with `preview: true` and run `cf previews deploy --prebuilt --preview-name <name>`
from the output directory. Use the same `exports` in both builds. The imported `exports`
and the execution context's `ctx.exports` both refer to the current Worker's classes.
Cloudflare [allocates an isolated namespace for each Preview](https://developers.cloudflare.com/workers/previews/resources/).
A named Durable Object binding to the production Worker would access production data.

## Options

Cloudflare settings use the [Build Output v1](https://developers.cloudflare.com/cf/projects/)
fields from `@cloudflare/config` directly, including `exports`, `limits` and `assets`.
The adapter generates the module manifest and always includes `nodejs_compat`.

- `name` identifies the Worker.
- `domains` lists custom hostnames. Setting at least one turns off the default workers.dev hostname.
- `preview` defaults to `false`. Set it to `true` to omit production domains and build for
  `cf previews deploy --prebuilt --preview-name <name>`. Reuse the name to update the same Preview.
- `previewUrls` controls workers.dev Preview and Version URLs on the parent Worker. Set it to `true`
  on the production build to make these URLs available when using custom domains. Cloudflare
  otherwise defaults to the Worker's workers.dev setting.
- `observability` configures [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
  and [Issues](https://developers.cloudflare.com/workers/observability/issues/). Set it to
  `{ enabled: true, redactQueryString: true, issues: { enabled: true } }` to collect logs, redact
  query string values, and group related failures. The adapter omits this setting unless you supply it.
- `compatibilityDate` pins the Workers runtime behavior. It defaults to `2026-12-08` with Node.js compatibility.
- `staticAssets` mounts additional public build directories by URL segment. For example,
  `{ docs: '../docs/dist' }` serves a sibling site's output under `/docs/`. Paths resolve from the Vite root.
  Build that site first and configure its base URL to match. The build rejects a mount that
  collides with an existing client path.

## Server source maps

For stack traces that point to your original files, set `build.sourcemap: true` in Vite's
`rsc` and `ssr` environments and in `cloudflare` when using a custom entry. The adapter copies external `.js.map` and `.mjs.map` files alongside
the server modules in the Worker bundle. The Cloudflare CLI uploads them with `cf deploy --prebuilt`.
Keep source maps off in the client environment unless you want them in the public assets.
