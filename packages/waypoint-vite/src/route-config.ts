import type { RouteManifest } from '@reduxjs/waypoint'

import type { DiscoveryConfig } from './application-discovery'

import { normalizePath, runnerImport } from 'vite'

export interface RouteConfig {
  readonly file: string
  readonly routes: RouteManifest
  readonly inputs: ReadonlySet<string>
}

/** Check the normalized shape, including that each parent precedes its children in the manifest. */
function isManifest(value: unknown): value is RouteManifest {
  if (!Array.isArray(value)) return false

  for (const [id, node] of value.entries()) {
    if (!node || node.id !== id || typeof node.file !== 'string') return false
    if (typeof node.pattern !== 'string' || !node.pattern.startsWith('/')) return false
    if (node.kind !== 'route' && node.kind !== 'layout' && node.kind !== 'index') return false

    const { parentId } = node
    if (parentId !== null && (!Number.isInteger(parentId) || parentId < 0 || parentId >= id)) return false
  }

  return true
}

/** Use a fresh Vite module graph so edits to imports take effect along with edits to the manifest itself. */
export async function loadRouteConfig(config: DiscoveryConfig, file: string): Promise<RouteConfig> {
  const { module, dependencies } = await runnerImport<{ routes?: unknown }>(file, {
    root: config.root,
    mode: config.mode,
    resolve: { alias: config.resolve.alias, preserveSymlinks: config.resolve.preserveSymlinks },
    logLevel: 'silent',
  })

  if (!isManifest(module.routes)) {
    throw new TypeError('Expected a named "routes" export created with defineRoutes().')
  }

  return { file, routes: module.routes, inputs: new Set([file, ...dependencies.map(normalizePath)]) }
}
