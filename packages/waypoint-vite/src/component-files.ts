import type { ResolvedConfig } from 'vite'

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { validateModuleDirectory } from './route-paths'

export type ComponentFile = { file: string; loader: boolean }

export function isComponentSource(file: string) {
  return /\.[jt]sx$/.test(file) && !/\.(?:client|server|schema)\./.test(file.split('/').at(-1)!)
}

export function componentExports(file: string) {
  const parsed = parseSync(file, readFileSync(file, 'utf8'))
  if (parsed.errors.length) throw new Error(`Cannot inspect component "${file}": ${parsed.errors[0]!.message}`)

  const names = new Set(
    parsed.module.staticExports.flatMap((statement) =>
      statement.entries
        .filter((entry) => !entry.isType)
        .map(({ exportName }) => (exportName.kind === 'Default' ? 'default' : exportName.name)),
    ),
  )

  if (names.has('default') && ['loader', 'select', 'Pending', 'Error'].some((name) => names.has(name))) {
    return { loader: names.has('loader') }
  }
}

/** Inspect runtime export names only. Ordinary JSX files never pass through the route splitter. */
export function discoverComponents(config: ResolvedConfig, routeFiles: ReadonlySet<string>) {
  const directory = join(config.root, 'components')
  const files = new Map<string, ComponentFile>()
  if (!existsSync(directory)) return files

  validateModuleDirectory(config.root, directory, config.publicDir, 'components directory')

  function visit(path: string) {
    const entries = readdirSync(path, { withFileTypes: true })
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue

      const child = join(path, entry.name)
      if (entry.isDirectory()) {
        visit(child)
        continue
      }

      if (!entry.isFile() || !isComponentSource(entry.name)) continue

      const id = normalizePath(config.resolve.preserveSymlinks ? child : realpathSync(child))
      if (routeFiles.has(id)) continue

      const exports = componentExports(child)
      if (exports) files.set(id, { file: normalizePath(relative(config.root, child)), ...exports })
    }
  }

  visit(directory)

  return files
}
