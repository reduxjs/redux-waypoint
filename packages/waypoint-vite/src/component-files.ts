import type { ResolvedConfig } from 'vite'

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { isIgnoredEntry, validateModuleDirectory } from './route-paths'

export type ComponentFile = {
  /** The root-relative filename that identifies the component across environments. */
  file: string
  loader: boolean
}

/** Alongside a default export, any of these makes a component managed rather than ordinary. */
const managedExports = ['loader', 'select', 'Pending', 'Error']

/** Whether a file is a .jsx or .tsx component rather than a .client, .server, or .schema companion. */
export function isComponentSource(file: string) {
  const filename = file.split('/').at(-1)!

  return /\.[jt]sx$/.test(file) && !/\.(?:client|server|schema)\./.test(filename)
}

/** Read a component's runtime export names. Returns undefined for an ordinary component. */
export function componentExports(file: string) {
  const parsed = parseSync(file, readFileSync(file, 'utf8'))
  if (parsed.errors.length) throw new Error(`Cannot inspect component "${file}": ${parsed.errors[0]!.message}`)

  const exportNames = new Set(
    parsed.module.staticExports
      .flatMap((statement) => statement.entries)
      .filter((entry) => !entry.isType)
      .map(({ exportName }) => (exportName.kind === 'Default' ? 'default' : exportName.name)),
  )

  const isManaged = exportNames.has('default') && managedExports.some((name) => exportNames.has(name))
  if (!isManaged) return

  return { loader: exportNames.has('loader') }
}

/**
 * Find the managed components beneath the root's components/ directory. Only export names
 * are inspected, so ordinary JSX files never pass through the route splitter.
 */
export function discoverComponents(config: ResolvedConfig, routeFiles: ReadonlySet<string>) {
  const directory = join(config.root, 'components')
  const files = new Map<string, ComponentFile>()
  if (!existsSync(directory)) return files

  validateModuleDirectory(config.root, directory, config.publicDir, 'components directory')

  /** Record the managed components in a directory and its subdirectories, in name order. */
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

      // A component that is also registered as a route is split as that route instead.
      const id = normalizePath(config.resolve.preserveSymlinks ? entryPath : realpathSync(entryPath))
      if (routeFiles.has(id)) continue

      const exports = componentExports(entryPath)
      if (exports) files.set(id, { file: normalizePath(relative(config.root, entryPath)), ...exports })
    }
  }

  visit(directory)

  return files
}
