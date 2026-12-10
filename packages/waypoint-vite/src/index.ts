import type { RouteManifest } from '@reduxjs/waypoint'
import type { PluginOption } from 'vite'

import type { ComponentFile } from './component-files'

import rsc from '@vitejs/plugin-rsc'
import { normalizePath } from 'vite'

import { applicationEntries } from './application'
import { entries } from './application-entries'
import { clientReferences } from './client-references'
import { isComponentData } from './module-ids'
import { routeModules } from './route-modules'

export type WaypointOptions = {
  /** Optional shared module whose default export is a defineStore() factory. */
  store?: string
  /**
   * Optional .server module whose `middleware` array runs before route matching for each request that Waypoint serves:
   * documents, client navigations and refreshes, component requests, action calls and native form submissions. It
   * also sees the 404 and 400 pages for unmatched URLs and invalid inputs. Waypoint answers a request that fails its
   * protocol checks, such as an unsupported method or a malformed action call, before the middleware runs. Only the
   * server imports it.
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
  const components = new Map<string, ComponentFile>()

  return [
    applicationEntries(options, splitModules, components),
    ...routeModules(splitModules, components),
    clientReferences(splitModules),
    rsc({
      entries,
      // The client view imports its own CSS. Applying the RSC CSS transform here would change what a loader returns.
      rscCssTransform: { filter: (file) => !isComponentData(file) && !splitModules.has(normalizePath(file)) },
    }),
  ]
}
