import type { DiscoveryConfig } from './application-discovery'

import { readdirSync, realpathSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { normalizePath } from 'vite'

import { isComponentSource } from './module-filenames'
import { inspectComponent } from './module-source'
import { isIgnoredEntry, validateModuleDirectory } from './route-paths'

export type ComponentFile = {
  /** All three builds use this filename relative to the app root to identify the component. */
  file: string
  loader: boolean
  hasInputs: boolean
  reexportsInputs: boolean
}

/**
 * A default component with any of these named exports uses Waypoint's managed component runtime. Components can't
 * have middleware or actions, but managing a file that exports them reports the mistake instead of shipping the file
 * whole.
 */
const managedExports = ['loader', 'middleware', 'actions', 'select', 'Pending', 'ErrorBoundary']

/** Inspect the runtime exports to tell whether Waypoint should manage this component and whether it has a loader. */
export function componentExports(file: string) {
  const { runtime, hasInputs, reexportsInputs } = inspectComponent(file)
  if (!runtime.has('default') || !managedExports.some((name) => runtime.has(name))) return

  return { loader: runtime.has('loader'), hasInputs, reexportsInputs }
}

/**
 * Find managed modules under the configured directory by their exports. Ordinary JSX files keep their
 * normal build behavior.
 */
export function discoverComponents(config: DiscoveryConfig, routeFiles: ReadonlySet<string>, directory: string) {
  const files = new Map<string, ComponentFile>()
  validateModuleDirectory(config.root, directory, config.publicDir, 'componentsDir')
  const stats = statSync(directory, { throwIfNoEntry: false })
  if (!stats) return files
  if (!stats.isDirectory()) throw new Error(`Expected componentsDir "${directory}" to be a directory.`)

  /** Visit siblings in filename order so the generated bindings are reproducible. */
  function visit(path: string) {
    const entries = readdirSync(path, { withFileTypes: true })
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

    for (const entry of entries) {
      if (isIgnoredEntry(entry.name)) continue

      const entryPath = join(path, entry.name)
      if (entry.isDirectory()) {
        visit(entryPath)
        continue
      }

      if (!entry.isFile() || !isComponentSource(entry.name)) continue

      // An explicitly registered route already has its own binding. Skip it here.
      const id = normalizePath(config.resolve.preserveSymlinks ? entryPath : realpathSync(entryPath))
      if (routeFiles.has(id)) continue

      const exports = componentExports(entryPath)
      if (exports) files.set(id, { file: normalizePath(relative(config.root, entryPath)), ...exports })
    }
  }

  visit(directory)

  return files
}
