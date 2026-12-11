import type { RouteManifest } from '@reduxjs/waypoint'
import type { PluginOption } from 'vite'

import type { ComponentRegistry } from './component-files'

import rsc from '@vitejs/plugin-rsc'
import { normalizePath } from 'vite'

import { applicationEntries } from './application'
import { entries } from './application-entries'
import { clientReferences } from './client-references'
import { parseModuleId } from './module-ids'
import { routeModules } from './route-modules'

export type WaypointOptions = {
  /**
   * Name the shared module whose default export is a defineStore() factory. When omitted, use store.ts or
   * store.js at the Vite root. If neither exists, use Waypoint's default store. Derive application store types
   * from the same factory used here.
   */
  store?: string
  /** Discover managed components in this Vite-root-relative directory (default: components/). */
  componentsDir?: string
  /**
   * Name the .server module exporting application middleware. When omitted, use middleware.server.ts or
   * middleware.server.js at the Vite root if present. Middleware runs for every method before Waypoint reads
   * the body, validates its protocol or matches routes. An endpoint that answers directly owns its authorization and
   * cross-origin policy. Call next() with the body unread to continue into Waypoint. Optionally export
   * `reportError: RequestErrorReporter` to receive server failures with the request, phase and available file name.
   */
  middleware?: string
} & (
  | {
      /** Use this normalized route tree. Module filenames resolve from the Vite root. */
      routes: RouteManifest
      routesDir?: never
    }
  | {
      routes?: never
      /**
       * Discover routes in this Vite-root-relative directory (default: routes/). Both name.tsx and name.server.tsx
       * declare the same path, as do their .jsx equivalents. Choose one file per route. Colocate non-JSX helpers
       * in .ts or .js files (use .server.ts or .server.js for server code). Keep reusable JSX outside this
       * directory or in a dot-prefixed directory, which discovery skips.
       */
      routesDir?: string
    }
)

/** Build the Fetch document handler, server renderer, and browser hydration entry from one route manifest. */
export function waypoint(options: WaypointOptions = {}): PluginOption[] {
  // The build plugins share these resolved IDs so they agree on which files need separate view and data exports.
  // Refresh them whenever Vite resolves the config.
  const splitModules = new Set<string>()
  const components: ComponentRegistry = { directory: '', files: new Map() }

  return [
    applicationEntries(options, splitModules, components),
    ...routeModules(splitModules, components),
    clientReferences(splitModules),
    rsc({
      entries,
      // The client view imports its own CSS. Applying the RSC CSS transform here would change what a loader returns.
      rscCssTransform: {
        filter: (file) => !parseModuleId(file).isComponentData && !splitModules.has(normalizePath(file)),
      },
    }),
  ]
}
