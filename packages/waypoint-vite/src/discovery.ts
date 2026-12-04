import type { RouteManifest } from '@reduxjs/waypoint'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { isIgnoredEntry, validateModuleDirectory } from './route-paths'

/** One entry accepted by defineRoutes(). The core package keeps its declaration type internal. */
type RouteDeclaration = Parameters<typeof defineRoutes>[0][number]

/** A scanned directory, reduced to the route modules it and its descendants contain. */
interface RouteDirectory {
  path: string
  /** Module name without its extension (index, layout, or a URL segment), mapped to its manifest filename. */
  modules: Map<string, string>
  directories: RouteDirectory[]
}

/** Whether a filename names a route module: a non-hidden .jsx or .tsx file that is not a companion. */
export function isRouteFile(name: string) {
  return /\.[jt]sx$/.test(name) && !name.startsWith('.') && !/\.(?:server|client|schema)\./.test(name)
}

/** Return a name as a literal URL segment, rejecting characters that are special in route paths. */
function literalSegment(name: string, file: string) {
  if (/[.[\]()*:?#%\\\p{Cc}]/u.test(name)) {
    throw new Error(`Invalid route name "${file}". Use a literal segment or a [param] directory.`)
  }

  return name
}

/** A [name] directory declares a URL parameter. Any other directory name is a literal segment. */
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
    } else if (entry.isFile() && isRouteFile(entry.name)) {
      const name = entry.name.replace(/\.[jt]sx$/, '')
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

  /** Join a child segment onto this directory's prefix, unless a layout consumed it. */
  function childPath(segment: string) {
    return base ? base + '/' + segment : segment
  }

  if (indexFile) children.push(base ? route(base, indexFile) : index(indexFile))

  for (const [name, file] of directory.modules) {
    if (name === 'layout' || name === 'index') continue

    children.push(route(childPath(literalSegment(name, file)), file))
  }

  let paramDirectory: string | undefined

  for (const subdirectory of directory.directories) {
    const name = relative(directory.path, subdirectory.path)
    const segment = directorySegment(name, subdirectory.path)

    if (segment.startsWith(':')) {
      if (paramDirectory) {
        throw new Error(
          `Ambiguous parameter directories "${paramDirectory}" and "${subdirectory.path}". Use one parameter name.`,
        )
      }

      paramDirectory = subdirectory.path
    }

    // A sibling module such as about.tsx and an about/ directory with its own index or layout would claim the same URL.
    const siblingModule = name === 'index' || name === 'layout' ? undefined : directory.modules.get(name)
    const destination = subdirectory.modules.get('layout') ?? subdirectory.modules.get('index')

    if (siblingModule && destination) {
      throw new Error(
        `Conflicting routes "${siblingModule}" and "${destination}" both declare the same URL. Choose one destination.`,
      )
    }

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
