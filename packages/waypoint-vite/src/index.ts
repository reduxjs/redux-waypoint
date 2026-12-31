import type { RouteManifest } from '@reduxjs/waypoint'
import type { PluginOption } from 'vite'

import { applicationEntries } from './application'
import { clientReferences } from './client-references'
import { developmentServer } from './development-server'
import { routeModules } from './route-modules'
import { rscPlugins } from './rsc-css'

export type WaypointOptions = {
  /**
   * Name the shared module whose default export is a defineStore() factory. When omitted, use store.ts or
   * store.js at the Vite root. If neither exists, use Waypoint's default store. Derive application store types
   * from the same factory used here.
   */
  store?: string
  /** Server entry relative to the Vite root. Defaults to server.ts or server.js. Set false to skip discovery. */
  server?: string | false
  /** Discover managed components in this Vite-root-relative directory (default: components/). */
  componentsDir?: string
  /**
   * Name the .server module exporting application middleware. When omitted, use middleware.server.ts or
   * middleware.server.js at the Vite root if present. Middleware runs for every method before Waypoint reads
   * the body, validates its protocol or runs route middleware. Middleware that answers directly owns
   * its authorization and cross-origin policy. Call next() with the body unread to continue into Waypoint.
   * Optionally export `reportError: RequestErrorReporter` to receive failures with the request, phase and file name.
   */
  middleware?: string
} & (
  | {
      /**
       * Supply a manifest from `defineRoutes()` to skip discovery. Module filenames resolve from the Vite root.
       * Choose either `routes` or `routesDir`.
       */
      routes: RouteManifest
      routesDir?: never
    }
  | {
      routes?: never
      /**
       * Select file-based routing in this Vite-root-relative directory, even if routes.ts or routes.js exists.
       * Both name.tsx and name.server.tsx declare the same path, as do their .jsx equivalents.
       * Use name.api.ts or name.api.js for an API route at that path. Choose one file per route.
       * Colocate non-JSX helpers in .ts or .js files (use .server.ts or .server.js
       * for server code). Keep reusable JSX outside this directory or in a dot-prefixed directory, which
       * discovery skips.
       */
      routesDir?: string
    }
)

/**
 * Build the Fetch document handler, server renderer, and browser hydration entry from one route manifest.
 * By default, read the named `routes` export from routes.ts or routes.js at the Vite root. If neither file
 * exists, discover routes in routes/. Set `routes` or `routesDir` to override this choice.
 */
export function waypoint(options: WaypointOptions = {}): PluginOption[] {
  const application = applicationEntries(options)

  return [
    application.plugin,
    developmentServer(application.stateFor),
    ...routeModules(application.stateFor),
    clientReferences(application.stateFor),
    ...rscPlugins(application.stateFor),
  ]
}
