import type { Plugin, ResolvedConfig } from 'vite'

import type { ForwardedExport } from './separate'

import { realpathSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, resolve } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { containsPath, physicalPath } from './route-paths'
import { analyzeRoute } from './separate'

// The private view module has one identity in the RSC manifest, SSR, and the browser.
// Application entry points always import the original filename.
const viewQuery = 'waypoint-view'
const schemaFile = /\.schema\.[cm]?[jt]sx?$/
const serverFile = /\.server\.[cm]?[jt]sx?$/

export function clientViewSpecifier(file: string) {
  return `${file}?${viewQuery}`
}

export function isClientView(id: string, files: ReadonlySet<string>) {
  const [file = '', query] = id.split('?')

  return files.has(file) && new URLSearchParams(query).has(viewQuery)
}

function exportView(names: string[], file: string) {
  const specifier = JSON.stringify(clientViewSpecifier(`./${basename(file)}`))

  return `export { ${names.map((name) => JSON.stringify(name)).join(', ')} } from ${specifier};\n`
}

/** Vite invokes this transform after lowering TypeScript and JSX. The binding analysis only needs the JavaScript AST. */
export function parseRoute(code: string, file: string) {
  const parsed = parseSync(file, code, { lang: 'js', sourceType: 'module', preserveParens: false })

  if (parsed.errors.length) throw new Error(`Cannot separate route "${file}": ${parsed.errors[0]!.message}`)

  return analyzeRoute(parsed.program, code, file)
}

export interface ResolvedRouteFiles {
  byFilename: ReadonlyMap<string, string>
  clientIds: ReadonlySet<string>
}

/** A filename identifies a loader execution, while its resolved Vite ID identifies the module to transform.
 * Several route nodes may share a filename, and two filenames may resolve to the same module.
 */
export function resolveRouteFiles(
  config: ResolvedConfig,
  routes: readonly { readonly file: string }[],
  clientIds: Set<string>,
): ResolvedRouteFiles {
  const byFilename = new Map<string, string>()
  const publicDirectory = config.publicDir && physicalPath(config.publicDir)

  for (const { file } of routes) {
    if (byFilename.has(file)) continue
    if (!/\.[jt]sx?$/.test(file) || /[?#]/.test(file) || /\.server\.[jt]s$/.test(file)) {
      throw new Error(`Expected a route component filename in the Waypoint manifest, received "${file}".`)
    }

    const path = resolve(config.root, file)
    const id = normalizePath(config.resolve.preserveSymlinks ? path : realpathSync(path))

    if (publicDirectory) {
      // preserveSymlinks controls module identity. Public-asset checks always use the target.
      const target = realpathSync.native(path)

      if (containsPath(config.publicDir, path) || containsPath(publicDirectory, target)) {
        throw new Error(`Waypoint route "${file}" is inside Vite's public directory, which copies files verbatim.`)
      }
    }

    byFilename.set(file, id)
  }

  // The transforms and entry generator share this set. Replace it only after validating the whole manifest.
  clientIds.clear()
  for (const id of byFilename.values()) {
    if (!serverFile.test(id)) clientIds.add(id)
  }

  return { byFilename, clientIds }
}

/** A registered route is split by export. Other modules execute as a whole if
 * the client imports them, so only forward across a known server or shared-schema boundary.
 */
function canForward({ exported, name, nested }: ForwardedExport, target: string, files: ReadonlySet<string>) {
  if (serverFile.test(target)) return true
  if (files.has(target)) {
    if (nested) return false
    return exported === 'loader' ? name === 'loader' : name === 'params' || name === 'search'
  }
  return exported !== 'loader' && schemaFile.test(target)
}

export function routeModules(files: ReadonlySet<string>): Plugin[] {
  return [
    {
      name: 'waypoint:module-boundaries',
      enforce: 'pre',

      resolveId(source, importer) {
        if (this.environment.name === 'client' && isBuiltin(source)) {
          this.error(`Node built-in "${source}" imported in the client environment by "${importer}".`)
        }
      },

      load(id) {
        const [file = '', query] = id.split('?')
        const environment = this.environment.name
        const serverHelper = environment === 'ssr' && /\.server\.[cm]?[jt]s$/.test(file)

        if (environment !== 'rsc' && !serverHelper && serverFile.test(file)) {
          this.error(`Server-only module imported in the ${environment} environment: ${file}`)
        }

        // Vite's asset loaders can otherwise publish the original file before JS transforms run.
        if (query && files.has(file) && /(?:^|&)(?:raw|url|inline|worker|sharedworker)(?:[=&]|$)/.test(query)) {
          this.error(`Cannot import Waypoint route "${file}" as an asset.`)
        }
      },

      outputOptions(output) {
        // A route sourcemap can contain its entire .tsx file, including the removed loader.
        // Keep the browser's filename/position mappings without embedding original source text.
        if (this.environment.name === 'client' && files.size) return { ...output, sourcemapExcludeSources: true }
      },
    },
    {
      name: 'waypoint:route-exports',
      async transform(code, id) {
        const [file = ''] = id.split('?')
        if (!files.has(file)) return

        const analysis = parseRoute(code, file)
        const view = isClientView(id, files)
        const sources = new Set(analysis.forwards.map(({ source }) => source))
        // Compare resolved IDs: relative paths and Vite aliases can name the same module.
        if (view) {
          for (const read of analysis.viewImports) sources.add(read.source)
        }

        const resolvedSources = new Map<string, string>()
        for (const source of sources) {
          const resolved = await this.resolve(source, file)
          if (resolved) resolvedSources.set(source, resolved.id.split('?', 1)[0]!)
        }

        for (const forward of analysis.forwards) {
          const target = resolvedSources.get(forward.source)
          if (target && canForward(forward, target, files)) continue

          const required =
            forward.exported === 'loader'
              ? 'a .server module or the loader of another registered route'
              : 'a .server module, a shared .schema module, or a schema export of another registered route'
          this.error(
            `Forwarded ${forward.exported} in "${file}" must come from ${required}. Received "${forward.source}".`,
          )
        }

        const server = this.environment.name === 'rsc'
        if (view) {
          const result = analysis.project('view', resolvedSources)

          // Vite's dev server fills missing sourcesContent from disk. A copied route must
          // not include its loader in the inline map sent with a browser module.
          if (!server && this.environment.mode === 'dev') return { code: result.code, map: { mappings: '' } }
          return result
        }

        if (!server) {
          return {
            code: exportView(analysis.viewExports, file),
            map: { mappings: '' },
          }
        }

        const data = analysis.project('data')

        return { code: data.code + '\n' + exportView(analysis.referenceExports, file), map: data.map }
      },
    },
  ]
}
