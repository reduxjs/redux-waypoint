import type { ResolvedConfig } from 'vite'

import type { ApplicationModule, DiscoveryConfig, ModuleDirectory } from './application-discovery'
import type { resolveApplicationFiles } from './application-files'
import type { ComponentFile } from './component-files'
import type { WaypointOptions } from './index'
import type { RouteConfig } from './route-config'

import { discoverApplication } from './application-discovery'
import { generateEntries } from './application-entries'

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
  readonly routeConfig: RouteConfig | undefined
  readonly modules: readonly ApplicationModule[]
  readonly entrySources: ReadonlyMap<string, string>
}

/** Build a candidate without changing any data used by a running plugin or server. */
export async function discoverBuildState(
  config: DiscoveryConfig,
  options: WaypointOptions,
  cached?: RouteConfig,
): Promise<BuildState> {
  const { routes, routeFiles, ...discovery } = await discoverApplication(config, options, cached)
  const { application, components } = discovery
  const splitModules = new Set([...routeFiles.clientIds, ...components.keys()])
  const entrySources = generateEntries(application, routes, routeFiles, components)

  return { ...discovery, splitModules, entrySources }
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
    if (current.components.get(id)?.loader !== component.loader) return false
  }

  return true
}
