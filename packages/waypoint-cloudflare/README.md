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

## Custom Worker entry point

Set `entrypoint` to a module relative to the Vite root. For example, this Worker handles
`/count` itself and lets Waypoint handle the rest of the application.

```ts
// vite.config.ts
import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    waypoint(),
    cloudflare({
      name: 'my-waypoint-app',
      entrypoint: 'worker.ts',
      exports: { Counter: { type: 'durable-object', storage: 'sqlite' } },
    }),
  ],
})
```

```ts
// worker.ts
import handleRequest from '@reduxjs/waypoint-cloudflare/handler'
import { DurableObject } from 'cloudflare:workers'

export class Counter extends DurableObject {
  async fetch() {
    const count = ((await this.ctx.storage.get<number>('count')) ?? 0) + 1
    await this.ctx.storage.put('count', count)
    return Response.json({ count })
  }
}

export default {
  fetch(request, _env, ctx) {
    if (new URL(request.url).pathname === '/count') {
      return ctx.exports.Counter.getByName('visits').fetch(request)
    }

    return handleRequest(request)
  },
} satisfies ExportedHandler
```

Vite compiles the module in the `cloudflare` environment, keeps named exports and leaves
`cloudflare:` imports for the Workers runtime. The adapter links the default import from
`@reduxjs/waypoint-cloudflare/handler` to the built Waypoint Fetch handler. Call it with
only the request. This import is available in a Worker build. The regular Waypoint dev
server and standalone Node server run the application directly.

The class needs both a JavaScript export and a declaration in `exports`. For editor types,
use [Cloudflare's type generation](https://developers.cloudflare.com/cf/projects/cloudflare-config/)
with the same entry module and export declarations. The [website](../../website/cursors/cloudflare.config.ts)
shares those declarations with Vite.

### Worker Previews

Build with `preview: true` and run `cf previews deploy --prebuilt --preview-name <name>`
from the output directory. Use the same `exports` in both builds. With `ctx.exports.Counter`,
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

## Runtime

Use APIs available in the Workers runtime. Cloudflare applies the Worker configuration when you deploy. See the [Waypoint website](../../website/app/vite.config.ts)
for an app that enables the adapter only in Cloudflare mode.
