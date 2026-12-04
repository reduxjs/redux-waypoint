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
  const clientRoutes = new Set<string>()
  const components = new Map<string, ComponentFile>()

  return [
    applicationEntries(options, clientRoutes, components),
    ...routeModules(clientRoutes, components),
    clientReferences(clientRoutes),
    rsc({
      entries,
      // A split route's client reference already owns its CSS. Its RSC facade exports
      // data functions, which must keep their own return values. Leave ordinary RSC
      // stylesheet handling enabled for explicit Server Components and their dependencies.
      rscCssTransform: { filter: (file) => !isComponentData(file) && !clientRoutes.has(normalizePath(file)) },
    }),
  ]
}
