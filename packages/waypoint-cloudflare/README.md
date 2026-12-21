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

## Options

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
`rsc` and `ssr` environments. The adapter copies external `.js.map` and `.mjs.map` files alongside
the server modules in the Worker bundle. The Cloudflare CLI uploads them with `cf deploy --prebuilt`.
Keep source maps off in the client environment unless you want them in the public assets.

## Runtime

Use APIs available in the Workers runtime. The adapter packages Vite's JavaScript modules and does
not provision resources or bind Cloudflare services. See the [Waypoint website](../../website/app/vite.config.ts)
for an app that enables the adapter only in Cloudflare mode.
