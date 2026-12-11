import type { ResolvedConfig } from 'vite'

import type { ComponentFile } from './component-files'
import type { WaypointOptions } from './index'

import { isAbsolute, resolve } from 'node:path'
import { normalizePath } from 'vite'

import { generateEntries } from './application-entries'
import { resolveApplicationFiles } from './application-files'
import { discoverComponents } from './component-files'
import { discoverRoutes } from './discovery'
import { resolveRouteFiles } from './route-modules'
import { isBeneath, physicalPath } from './route-paths'

/** Filesystem events and Vite module IDs can use either spelling of a symlinked directory. */
export interface ModuleDirectory {
  readonly path: string
  readonly physical: string
}

export interface BuildModules {
  readonly splitModules: ReadonlySet<string>
  readonly components: ReadonlyMap<string, ComponentFile>
  readonly componentsDir: ModuleDirectory
  readonly routesDir?: ModuleDirectory | undefined
}

export type ReadBuildModules = (config: ResolvedConfig) => BuildModules

/** Entries and the module classifications they import come from the same completed scan. */
export interface BuildState extends BuildModules {
  readonly application: ReturnType<typeof resolveApplicationFiles>
  readonly entrySources: ReadonlyMap<string, string>
}

function moduleDirectory(
  config: ResolvedConfig,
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

function resolveRoutes(config: ResolvedConfig, options: WaypointOptions) {
  if (options.routes !== undefined) {
    if (options.routesDir !== undefined) {
      throw new Error('Choose either routes or routesDir in the Waypoint configuration.')
    }

    return { routes: options.routes, routesDir: undefined }
  }

  const routesDir = moduleDirectory(config, 'routesDir', options.routesDir)
  return { routes: discoverRoutes(config.root, routesDir.path, config.publicDir), routesDir }
}

/** Build a candidate without changing any data used by a running plugin or server. */
export function discoverBuildState(config: ResolvedConfig, options: WaypointOptions): BuildState {
  const application = resolveApplicationFiles(config, options)
  const { routes, routesDir } = resolveRoutes(config, options)
  const routeFiles = resolveRouteFiles(config, routes)

  const componentsDir = moduleDirectory(config, 'componentsDir', options.componentsDir)
  const components = discoverComponents(config, new Set(routeFiles.byFilename.values()), componentsDir.path)
  const splitModules = new Set([...routeFiles.clientIds, ...components.keys()])
  const entrySources = generateEntries(application, routes, routeFiles, components)

  return { application, componentsDir, routesDir, components, splitModules, entrySources }
}

/** Keep the running graphs for ordinary HMR edits. Restart when bindings or discovery paths change. */
export function sameBuildBindings(next: BuildState, current: BuildState) {
  if (
    next.componentsDir.physical !== current.componentsDir.physical ||
    next.routesDir?.physical !== current.routesDir?.physical
  ) {
    return false
  }

  const candidates = current.application.candidates
  if (
    next.application.candidates.size !== candidates.size ||
    [...next.application.candidates].some((file) => !candidates.has(file))
  ) {
    return false
  }

  // Entry sources include the manifest, resolved module IDs, and selected store and middleware imports.
  for (const [id, source] of next.entrySources) {
    if (current.entrySources.get(id) !== source) return false
  }

  // A component can keep its file and change how its generated facade loads it.
  for (const [id, component] of next.components) {
    const previous = current.components.get(id)
    if (!previous || previous.loader !== component.loader || previous.props !== component.props) return false
  }

  return true
}
