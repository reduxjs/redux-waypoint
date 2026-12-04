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
} & (
  | {
      /** Use this normalized route tree. Module filenames resolve from the Vite root. */
      routes: RouteManifest
      routesDir?: never
    }
  | {
      routes?: never
      /** Discover modules in this Vite-root-relative directory. Defaults to routes/. */
      routesDir?: string
    }
)

/** Build the Fetch document handler, server renderer, and browser hydration entry from one route manifest. */
export function waypoint(options: WaypointOptions = {}): PluginOption[] {
  // The build plugins share these resolved IDs so they agree on which files need separate view and data exports.
  // Refresh them whenever Vite resolves the config.
  const splitModules = new Set<string>()
  const components = new Map<string, ComponentFile>()

  /**
   * The client view imports its own CSS. Skip the RSC CSS transform for split modules so their data functions
   * keep their return values. Explicit Server Components and their dependencies still use the transform.
   */
  const usesRscCssTransform = (file: string) => !isComponentData(file) && !splitModules.has(normalizePath(file))

  return [
    applicationEntries(options, splitModules, components),
    ...routeModules(splitModules, components),
    clientReferences(splitModules),
    rsc({ entries, rscCssTransform: { filter: usesRscCssTransform } }),
  ]
}
