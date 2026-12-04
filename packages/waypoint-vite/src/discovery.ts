import type { RouteManifest } from '@reduxjs/waypoint'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { validateModuleDirectory } from './route-paths'

type Declaration = Parameters<typeof defineRoutes>[0][number]

export function isRouteFile(name: string) {
  return /\.[jt]sx$/.test(name) && !name.startsWith('.') && !/\.(?:server|client|schema)\./.test(name)
}

function segment(name: string, file: string, directory: boolean) {
  const param = directory && /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/.exec(name)
  if (param) return ':' + param[1]

  if (/[.[\]()*:?#%\\\p{Cc}]/u.test(name)) {
    throw new Error(`Invalid route name "${file}". Use a literal segment or a [param] directory.`)
  }
  return name
}

interface Directory {
  path: string
  modules: Map<string, string>
  directories: Directory[]
}

/** Keep only directories containing route modules. In particular, companions alone introduce no URL segments. */
function readDirectory(root: string, path: string): Directory {
  const modules = new Map<string, string>()
  const directories: Directory[] = []

  const entries = readdirSync(path, { withFileTypes: true })
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue

    const absolute = join(path, entry.name)

    if (entry.isDirectory()) {
      const child = readDirectory(root, absolute)

      if (child.modules.size || child.directories.length) directories.push(child)
    } else if (entry.isFile() && isRouteFile(entry.name)) {
      const name = entry.name.slice(0, -4)
      const file = './' + relative(root, absolute).split(sep).join('/')
      const previous = modules.get(name)

      if (previous) throw new Error(`Duplicate ${name} route modules "${previous}" and "${file}". Choose one module.`)
      modules.set(name, file)
    }
  }

  return { path, modules, directories }
}

/** A directory without a layout passes its prefix to each child. Its index is a leaf
 * at that prefix. A real layout consumes the prefix and starts a new nesting level.
 */
function declarations(directory: Directory, prefix: string): Declaration[] {
  const layoutFile = directory.modules.get('layout')
  const indexFile = directory.modules.get('index')
  const base = layoutFile ? '' : prefix
  const children: Declaration[] = []

  if (indexFile) children.push(base ? route(base, indexFile) : index(indexFile))

  function childPath(part: string) {
    return base ? base + '/' + part : part
  }

  for (const [name, file] of directory.modules) {
    if (name !== 'layout' && name !== 'index') children.push(route(childPath(segment(name, file, false)), file))
  }

  let paramDirectory: string | undefined

  for (const child of directory.directories) {
    const name = relative(directory.path, child.path)
    const part = segment(name, child.path, true)

    if (part.startsWith(':')) {
      if (paramDirectory) {
        throw new Error(
          `Ambiguous parameter directories "${paramDirectory}" and "${child.path}". Use one parameter name.`,
        )
      }

      paramDirectory = child.path
    }

    const page = name === 'index' || name === 'layout' ? undefined : directory.modules.get(name)
    const destination = child.modules.get('layout') ?? child.modules.get('index')

    if (page && destination) {
      throw new Error(
        `Conflicting routes "${page}" and "${destination}" both declare the same URL. Choose one destination.`,
      )
    }

    children.push(...declarations(child, childPath(part)))
  }

  if (!layoutFile) return children
  return [prefix ? route(prefix, layoutFile, children) : layout(layoutFile, children)]
}

/** Discover a tree at build time and use the same normalization as explicit configuration. */
export function discoverRoutes(root: string, directory: string, publicDir?: string): RouteManifest {
  validateModuleDirectory(root, directory, publicDir)

  const info = statSync(directory, { throwIfNoEntry: false })

  if (!info) return []
  if (!info.isDirectory()) throw new Error(`Expected a route directory at "${directory}", found a file.`)

  return defineRoutes(declarations(readDirectory(root, directory), ''))
}
