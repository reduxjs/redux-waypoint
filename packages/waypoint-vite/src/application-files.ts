import type { DiscoveryConfig } from './application-discovery'
import type { WaypointOptions } from './index'

import { lstatSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { normalizePath } from 'vite'

import { isServerHelper, isServerModule } from './module-filenames'
import { containsPath, physicalPath } from './route-paths'

/** Resolve only the explicit filename, or check both conventional extensions before choosing a module. */
export function resolveApplicationFiles(config: DiscoveryConfig, options: WaypointOptions) {
  const candidates = new Set<string>()

  const serverFiles = new Set<string>()

  function select(option: 'store' | 'middleware' | 'routes' | 'server', basename: string, override?: string) {
    if (override !== undefined && (typeof override !== 'string' || !override.trim() || /[?#\0]/.test(override))) {
      throw new Error(`Expected a ${option} module filename in the Waypoint configuration.`)
    }

    const names = override === undefined ? [basename + '.ts', basename + '.js'] : [override]
    const paths = names.map((name) => normalizePath(resolve(config.root, name)))
    for (const path of paths) candidates.add(path)

    // lstat counts a dangling link as a candidate, so it gets a diagnostic instead of silently selecting the fallback.
    const found = override === undefined ? paths.filter((path) => lstatSync(path, { throwIfNoEntry: false })) : paths
    if (found.length > 1) {
      const hint =
        option === 'routes' ? 'Keep only one route configuration.' : `Set the ${option} option to choose one.`
      throw new Error(`Ambiguous Waypoint ${option}: found "${found.join('" and "')}". ${hint}`)
    }

    const [file] = found
    if (!file) return undefined

    if (option === 'middleware' && !isServerHelper(file)) {
      throw new Error(
        `Waypoint middleware module "${override}" must be a .server module, such as middleware.server.ts.`,
      )
    }
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Waypoint ${option} module "${file}" must name an existing file.`)
    }

    const target = normalizePath(physicalPath(file))
    if (
      config.publicDir &&
      (containsPath(config.publicDir, file) || containsPath(physicalPath(config.publicDir), target))
    ) {
      throw new Error(`Waypoint ${option} module "${file}" is inside Vite's public directory.`)
    }
    if (option === 'middleware' && !isServerHelper(target)) {
      throw new Error(
        `Waypoint middleware module "${file}" must resolve to a .server module. It resolves to "${target}".`,
      )
    }
    if (option === 'store' && (isServerModule(file) || isServerModule(target))) {
      throw new Error(`Waypoint store module "${file}" must be shared with the browser.`)
    }

    if (option === 'server') {
      // Protect both spellings even when the application preserves symlinks.
      serverFiles.add(file)
      serverFiles.add(target)
    }

    candidates.add(target)
    return config.resolve.preserveSymlinks ? file : target
  }

  const server = options.server === false ? undefined : select('server', 'server', options.server)
  const store = select('store', 'store', options.store)
  const middleware = select('middleware', 'middleware.server', options.middleware)
  const routeConfigFile =
    options.routes === undefined && options.routesDir === undefined ? select('routes', 'routes') : undefined

  return { server, serverFiles, store, middleware, routeConfigFile, candidates }
}
