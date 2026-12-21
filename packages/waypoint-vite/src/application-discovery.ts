import type { RouteManifest } from '@reduxjs/waypoint'
import type { ResolvedConfig } from 'vite'

import type { WaypointOptions } from './index'
import type { RouteConfig } from './route-config'
import type { ResolvedRouteFiles } from './route-modules'

import { isAbsolute, resolve } from 'node:path'
import { normalizePath } from 'vite'

import { resolveApplicationFiles } from './application-files'
import { discoverComponents } from './component-files'
import { discoverRoutes } from './discovery'
import { readRouteId } from './module-source'
import { loadRouteConfig } from './route-config'
import { resolveRouteFiles } from './route-modules'
import { isBeneath, physicalPath } from './route-paths'

/** The resolution settings needed for discovery without a Vite server or plugin instance. */
export type DiscoveryConfig = Pick<ResolvedConfig, 'root' | 'publicDir' | 'mode'> & {
  resolve: Pick<ResolvedConfig['resolve'], 'alias' | 'preserveSymlinks'>
}

/** Filesystem events and Vite module IDs can use either spelling of a symlinked directory. */
export interface ModuleDirectory {
  readonly path: string
  readonly physical: string
}

/** One record per normalized absolute source file. Each mount retains its own manifest ID and pattern. */
export type ApplicationModule =
  | {
      readonly kind: 'route'
      readonly file: string
      readonly routeId: string | undefined
      readonly mounts: RouteManifest
    }
  | {
      readonly kind: 'component'
      readonly file: string
      readonly hasInputs: boolean
      readonly reexportsInputs: boolean
    }

function moduleDirectory(
  config: DiscoveryConfig,
  option: 'routesDir' | 'componentsDir',
  name = option === 'routesDir' ? 'routes' : 'components',
): ModuleDirectory {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    isAbsolute(name) ||
    !isBeneath(config.root, resolve(config.root, name))
  ) {
    throw new Error(`Expected ${option} to name a directory beneath the Vite root, received "${name}".`)
  }

  const path = resolve(config.root, name)
  return { path, physical: normalizePath(physicalPath(path)) }
}

async function resolveRoutes(
  config: DiscoveryConfig,
  options: WaypointOptions,
  file: string | undefined,
  cached?: RouteConfig,
) {
  if (options.routes !== undefined && options.routesDir !== undefined) {
    throw new Error('Choose either routes or routesDir in the Waypoint configuration.')
  }

  let routeConfig: RouteConfig | undefined
  let routesDir: ModuleDirectory | undefined
  let routes = options.routes

  try {
    if (file) {
      routeConfig = cached?.file === file ? cached : await loadRouteConfig(config, file)
      routes = routeConfig.routes
    } else if (routes === undefined) {
      routesDir = moduleDirectory(config, 'routesDir', options.routesDir)
      routes = discoverRoutes(config.root, routesDir.path, config.publicDir)
    }

    return { routes, routesDir, routeConfig, routeFiles: resolveRouteFiles(config, routes) }
  } catch (cause) {
    if (!file) throw cause

    const message = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`Invalid Waypoint route configuration "${file}": ${message}`, { cause })
  }
}

/** Different manifest filenames can resolve to one module. Inspect it and reserve its name only once. */
function describeRoutes(routes: RouteManifest, files: ResolvedRouteFiles) {
  const mounts = new Map<string, RouteManifest[number][]>()
  for (const node of routes) {
    const file = files.byFilename.get(node.file)!
    const existing = mounts.get(file)

    if (existing) existing.push(node)
    else mounts.set(file, [node])
  }

  const modules: ApplicationModule[] = []
  const names = new Map<string, string>()
  for (const [file, nodes] of mounts) {
    const routeId = readRouteId(file)
    if (routeId !== undefined) {
      const previous = names.get(routeId)

      if (previous) {
        throw new Error(
          `Duplicate routeId "${routeId}" in "${previous}" and "${file}". Choose a unique ID for each module.`,
        )
      }

      names.set(routeId, file)
    }

    modules.push({ kind: 'route', file, routeId, mounts: nodes })
  }

  return modules
}

/**
 * Resolve the application once for all consumers, before generating any Vite entries. Compare `modules`
 * across scans for type generation, independently of whether the runtime bindings changed.
 * Only reuse an executable route configuration while none of its inputs have changed.
 */
export async function discoverApplication(
  config: DiscoveryConfig,
  options: WaypointOptions = {},
  cached?: RouteConfig,
) {
  const application = resolveApplicationFiles(config, options)
  const { routes, routesDir, routeConfig, routeFiles } = await resolveRoutes(
    config,
    options,
    application.routeConfigFile,
    cached,
  )

  if (routeConfig) {
    for (const file of routeConfig.inputs) application.candidates.add(file)
  }

  // An existing route can gain or lose a routeId without changing its manifest entry. Configured routes
  // may live outside the routes directory. Watch both the configured path and its resolved module ID.
  for (const [filename, id] of routeFiles.byFilename) {
    application.candidates.add(normalizePath(resolve(config.root, filename)))
    application.candidates.add(id)
  }

  const componentsDir = moduleDirectory(config, 'componentsDir', options.componentsDir)
  const modules = describeRoutes(routes, routeFiles)
  const components = discoverComponents(config, new Set(routeFiles.byFilename.values()), componentsDir.path)

  for (const [file, { hasInputs, reexportsInputs }] of components) {
    modules.push({ kind: 'component', file, hasInputs, reexportsInputs })
  }

  return { application, componentsDir, routesDir, routeConfig, routes, routeFiles, components, modules }
}
