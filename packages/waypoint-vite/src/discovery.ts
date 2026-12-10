import type { RouteManifest } from '@reduxjs/waypoint'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { isIgnoredEntry, validateModuleDirectory } from './route-paths'

/** Use the entry type from `defineRoutes()` so discovery accepts the same declarations. */
type RouteDeclaration = Parameters<typeof defineRoutes>[0][number]

/** The route modules and child directories found by a directory scan. */
interface RouteDirectory {
  path: string
  /** Look up a module's manifest filename by its name without the extension, such as `index` or `layout`. */
  modules: Map<string, string>
  directories: RouteDirectory[]
}

/** The route's name without its JSX extension or optional server suffix. Companion files have no route name. */
export function routeModuleName(filename: string) {
  const name = filename.replace(/(?:\.server)?\.[jt]sx$/, '')
  if (name === filename || filename.startsWith('.') || /\.(?:server|client|schema)(?:\.|$)/.test(name)) return

  return name
}

/** Reject names that would turn a literal filename into a different route pattern. */
function literalSegment(name: string, file: string) {
  if (/[.[\]()*:?#%\\\p{Cc}]/u.test(name)) {
    throw new Error(`Invalid route name "${file}". Use a literal segment or a [param] directory.`)
  }

  return name
}

/** A directory like `[id]` adds a named parameter. Other directories add a literal segment. */
function directorySegment(name: string, path: string) {
  const param = /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/.exec(name)
  if (param) return ':' + param[1]

  return literalSegment(name, path)
}

/** Keep only directories containing route modules. In particular, companions alone introduce no URL segments. */
function readDirectory(root: string, path: string): RouteDirectory {
  const modules = new Map<string, string>()
  const directories: RouteDirectory[] = []

  const entries = readdirSync(path, { withFileTypes: true })
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  for (const entry of entries) {
    if (isIgnoredEntry(entry.name)) continue

    const entryPath = join(path, entry.name)

    if (entry.isDirectory()) {
      const subdirectory = readDirectory(root, entryPath)
      const hasRoutes = subdirectory.modules.size > 0 || subdirectory.directories.length > 0

      if (hasRoutes) directories.push(subdirectory)
    } else if (entry.isFile()) {
      const name = routeModuleName(entry.name)
      if (name === undefined) continue

      const file = './' + relative(root, entryPath).split(sep).join('/')
      const previous = modules.get(name)

      if (previous) throw new Error(`Duplicate ${name} route modules "${previous}" and "${file}". Choose one module.`)
      modules.set(name, file)
    }
  }

  return { path, modules, directories }
}

/**
 * A directory without a layout passes its prefix to each child. Its index is a leaf
 * at that prefix. A real layout consumes the prefix and starts a new nesting level.
 */
function routeDeclarations(directory: RouteDirectory, prefix: string): RouteDeclaration[] {
  const layoutFile = directory.modules.get('layout')
  const indexFile = directory.modules.get('index')
  const base = layoutFile ? '' : prefix
  const children: RouteDeclaration[] = []

  /** A layout already adds this directory's prefix. Include the prefix here only when its child still needs it. */
  function childPath(segment: string) {
    return base ? base + '/' + segment : segment
  }

  if (indexFile) children.push(base ? route(base, indexFile) : index(indexFile))

  for (const [name, file] of directory.modules) {
    if (name === 'layout' || name === 'index') continue

    children.push(route(childPath(literalSegment(name, file)), file))
  }

  for (const subdirectory of directory.directories) {
    const name = relative(directory.path, subdirectory.path)
    const segment = directorySegment(name, subdirectory.path)

    children.push(...routeDeclarations(subdirectory, childPath(segment)))
  }

  if (!layoutFile) return children
  return [prefix ? route(prefix, layoutFile, children) : layout(layoutFile, children)]
}

/** Discover a tree at build time and use the same normalization as explicit configuration. */
export function discoverRoutes(root: string, directory: string, publicDir?: string): RouteManifest {
  validateModuleDirectory(root, directory, publicDir)

  const stats = statSync(directory, { throwIfNoEntry: false })

  if (!stats) return []
  if (!stats.isDirectory()) throw new Error(`Expected a route directory at "${directory}", found a file.`)

  return defineRoutes(routeDeclarations(readDirectory(root, directory), ''))
}
