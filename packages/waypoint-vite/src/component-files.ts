import type { ResolvedConfig } from 'vite'

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { moduleDiagnostic } from './diagnostics'
import { isIgnoredEntry, validateModuleDirectory } from './route-paths'

export type ComponentFile = {
  /** All three builds use this filename relative to the app root to identify the component. */
  file: string
  loader: boolean
  /** A `props` schema lets the browser load the component with a request of its own. */
  props: boolean
}

/** Resolved directory used by the source guard, and the modules discovered for the current Vite config. */
export type ComponentRegistry = {
  directory: string
  files: Map<string, ComponentFile>
}

/**
 * A default component with any of these named exports uses Waypoint's managed component runtime. Components can't
 * have middleware or actions, but managing a file that exports them reports the mistake instead of shipping the file
 * whole.
 */
const managedExports = ['loader', 'props', 'middleware', 'actions', 'select', 'Pending', 'ErrorBoundary']

/** Look for JSX or TSX components and skip their client, server, and schema companion files. */
export function isComponentSource(file: string) {
  const filename = file.split('/').at(-1)!

  return /\.[jt]sx$/.test(file) && !/\.(?:client|server|schema)\./.test(filename)
}

/** Inspect the runtime exports to tell whether Waypoint should manage this component and whether it has a loader. */
export function componentExports(file: string) {
  const code = readFileSync(file, 'utf8')
  const parsed = parseSync(file, code)

  const error = parsed.errors[0]
  if (error) {
    const message = `Cannot inspect managed component candidate "${file}": ${error.message}`
    const diagnostic = moduleDiagnostic(message, file, code, error.labels[0]?.start ?? 0)

    throw Object.assign(
      new Error(`${message}\n${file}:${diagnostic.loc.line}:${diagnostic.loc.column + 1}\n${diagnostic.frame}`),
      { loc: diagnostic.loc, frame: diagnostic.frame },
    )
  }

  const exportNames = new Set(
    parsed.module.staticExports
      .flatMap((statement) => statement.entries)
      .filter((entry) => !entry.isType)
      .map(({ exportName }) => (exportName.kind === 'Default' ? 'default' : exportName.name)),
  )

  const isManaged = exportNames.has('default') && managedExports.some((name) => exportNames.has(name))
  if (!isManaged) return

  return { loader: exportNames.has('loader'), props: exportNames.has('props') }
}

/**
 * Find managed modules under the configured directory by their exports. Ordinary JSX files keep their
 * normal build behavior.
 */
export function discoverComponents(config: ResolvedConfig, routeFiles: ReadonlySet<string>, directory: string) {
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
