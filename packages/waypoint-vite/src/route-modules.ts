import type { Plugin, ResolvedConfig } from 'vite'

import type { ComponentFile } from './component-files'
import type { ForwardedExport, RouteAnalysis } from './separate'

import { existsSync, realpathSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, join, relative, resolve } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { componentExports, isComponentSource } from './component-files'
import {
  clientViewSpecifier,
  componentDataSpecifier,
  isClientView,
  isComponentData,
  runtimeModulePath,
} from './module-ids'
import { containsPath, isIgnoredEntry, physicalPath } from './route-paths'
import { analyzeRoute } from './separate'

const schemaFile = /\.schema\.[cm]?[jt]sx?$/
const serverFile = /\.server\.[cm]?[jt]sx?$/
const serverHelperFile = /\.server\.[cm]?[jt]s$/

/** Query parameters that make Vite serve a module's source as an asset instead of running the JS transforms. */
const assetQuery = /(?:^|&)(?:raw|url|inline|worker|sharedworker)(?:[=&]|$)/

/** Re-export the given names from the module's client view. */
function exportView(names: string[], file: string) {
  const specifier = JSON.stringify(clientViewSpecifier(`./${basename(file)}`))

  return `export { ${names.map((name) => JSON.stringify(name)).join(', ')} } from ${specifier};\n`
}

/** Whether an export is named, since a component facade defines its own default export. */
function isNamedExport(name: string) {
  return name !== 'default'
}

/**
 * Replace a managed component module with a facade around its default export.
 * On the server, it renders through the current component request. Elsewhere, it binds the client view.
 */
function componentFacade(file: string, component: ComponentFile, analysis: RouteAnalysis, server: boolean) {
  const localFile = './' + basename(file)
  const componentKey = JSON.stringify(component.file)

  if (server) {
    return [
      `import { serverComponent } from ${JSON.stringify(runtimeModulePath('component-request.tsx'))}`,
      `export * from ${JSON.stringify(componentDataSpecifier(localFile))}`,
      `export default serverComponent(${componentKey})`,
      exportView(analysis.referenceExports.filter(isNamedExport), file),
    ].join('\n')
  }

  return [
    `import { bindComponent } from ${JSON.stringify(runtimeModulePath('component-view.tsx'))}`,
    `import * as view from ${JSON.stringify(clientViewSpecifier(localFile))}`,
    `export default bindComponent(${componentKey}, view, ${component.loader})`,
    exportView(analysis.viewExports.filter(isNamedExport), file),
  ].join('\n')
}

/** Vite invokes this transform after lowering TypeScript and JSX. The binding analysis only needs the JavaScript AST. */
export function parseRoute(code: string, file: string) {
  const parsed = parseSync(file, code, { lang: 'js', sourceType: 'module', preserveParens: false })

  if (parsed.errors.length) throw new Error(`Cannot separate route "${file}": ${parsed.errors[0]!.message}`)

  return analyzeRoute(parsed.program, code, file)
}

export interface ResolvedRouteFiles {
  /** Each manifest filename, mapped to the resolved ID of the module it names. */
  byFilename: ReadonlyMap<string, string>
  /** Resolved IDs of the client-capable routes, which are every route except .server modules. */
  clientIds: ReadonlySet<string>
}

/**
 * A filename identifies a loader execution, while its resolved Vite ID identifies the module to transform.
 * Several route nodes may share a filename, and two filenames may resolve to the same module.
 */
export function resolveRouteFiles(
  config: ResolvedConfig,
  routes: readonly { readonly file: string }[],
  clientIds: Set<string>,
): ResolvedRouteFiles {
  const byFilename = new Map<string, string>()
  const physicalPublicDir = config.publicDir && physicalPath(config.publicDir)

  for (const { file } of routes) {
    if (byFilename.has(file)) continue

    const isComponentFilename = /\.[jt]sx?$/.test(file) && !/[?#]/.test(file) && !/\.server\.[jt]s$/.test(file)
    if (!isComponentFilename) {
      throw new Error(`Expected a route component filename in the Waypoint manifest, received "${file}".`)
    }

    const path = resolve(config.root, file)
    const id = normalizePath(config.resolve.preserveSymlinks ? path : realpathSync(path))

    if (physicalPublicDir) {
      // preserveSymlinks controls module identity. Public-asset checks always use the target.
      const target = realpathSync.native(path)

      if (containsPath(config.publicDir, path) || containsPath(physicalPublicDir, target)) {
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

/**
 * A registered route is split by export. Other modules execute as a whole if
 * the client imports them, so only forward across a known server or shared-schema boundary.
 */
function canForward({ exported, name, nested }: ForwardedExport, target: string, splitModules: ReadonlySet<string>) {
  if (serverFile.test(target)) return true

  if (splitModules.has(target)) {
    if (nested) return false
    return exported === 'loader' ? name === 'loader' : name === 'params' || name === 'search'
  }

  return exported !== 'loader' && schemaFile.test(target)
}

/** Describe the sources canForward accepts, for the error raised when a forward is rejected. */
function allowedForwardSources(exported: ForwardedExport['exported']) {
  return exported === 'loader'
    ? 'a .server module or the loader of another registered route'
    : 'a .server module, a shared .schema module, or a schema export of another registered route'
}

/**
 * A dev request can beat the manifest restart when an ordinary JSX file acquires a loader.
 * Recognize such a component before it is registered, so its unsplit source never enters a client graph.
 */
function isUnregisteredComponent(root: string, file: string, splitModules: ReadonlySet<string>) {
  if (splitModules.has(file)) return false
  if (!containsPath(join(root, 'components'), file) || !isComponentSource(file)) return false

  const segments = normalizePath(relative(root, file)).split('/')
  if (segments.some((segment) => isIgnoredEntry(segment))) return false

  return existsSync(file) && componentExports(file) !== undefined
}

/** Reject imports that would carry server code or unsplit module source across an environment boundary. */
function moduleBoundaries(splitModules: ReadonlySet<string>, components: ReadonlyMap<string, ComponentFile>): Plugin {
  return {
    name: 'waypoint:module-boundaries',
    enforce: 'pre',

    /** Reject Node built-in imports in the client environment. */
    resolveId(source, importer) {
      if (this.environment.name === 'client' && isBuiltin(source)) {
        this.error(`Node built-in "${source}" imported in the client environment by "${importer}".`)
      }
    },

    /** Reject loads that would expose server-only code or unsplit module source to the requesting environment. */
    load(id) {
      const [file = '', query] = id.split('?')
      const environment = this.environment.name
      const isRsc = environment === 'rsc'
      const isDevClientGraph = !isRsc && this.environment.mode === 'dev'

      if (isDevClientGraph && isUnregisteredComponent(this.environment.config.root, file, splitModules)) {
        this.error(`Waiting for Waypoint to register managed component "${file}".`)
      }

      if (!isRsc && components.has(file) && isComponentData(id)) {
        this.error('Managed component data is only available on the server.')
      }

      const isSsrServerHelper = environment === 'ssr' && serverHelperFile.test(file)

      if (!isRsc && !isSsrServerHelper && serverFile.test(file)) {
        this.error(`Server-only module imported in the ${environment} environment: ${file}`)
      }

      // Vite's asset loaders can otherwise publish the original file before JS transforms run.
      if (query && splitModules.has(file) && assetQuery.test(query)) {
        this.error(`Cannot import Waypoint ${components.has(file) ? 'component' : 'route'} "${file}" as an asset.`)
      }
    },

    /** Exclude original source text from client sourcemaps whenever any module is split. */
    outputOptions(output) {
      // A route sourcemap can contain its entire .tsx file, including the removed loader.
      // Keep the browser's filename/position mappings without embedding original source text.
      if (this.environment.name === 'client' && splitModules.size) return { ...output, sourcemapExcludeSources: true }
    },
  }
}

/** Replace each split module with the projection of its exports that the requesting environment may see. */
function routeExports(splitModules: ReadonlySet<string>, components: ReadonlyMap<string, ComponentFile>): Plugin {
  return {
    name: 'waypoint:route-exports',

    /** Validate forwarded exports, then replace a split module with its view, data, or facade projection. */
    async transform(code, id) {
      const [file = ''] = id.split('?')
      if (!splitModules.has(file)) return

      const analysis = parseRoute(code, file)
      const isView = isClientView(id, splitModules)
      const isRsc = this.environment.name === 'rsc'

      // Resolve the sources of forwarded exports and, for a client view, of the imports it reads. Relative
      // paths and Vite aliases can spell the same module differently, so the checks below compare resolved IDs.
      const sources = new Set(analysis.forwards.map(({ source }) => source))
      if (isView) {
        for (const read of analysis.viewImports) sources.add(read.source)
      }

      const resolvedSources = new Map<string, string>()
      for (const source of sources) {
        const resolved = await this.resolve(source, file)
        if (resolved) resolvedSources.set(source, resolved.id.split('?', 1)[0]!)
      }

      for (const forward of analysis.forwards) {
        const target = resolvedSources.get(forward.source)
        if (target && canForward(forward, target, splitModules)) continue

        const required = allowedForwardSources(forward.exported)
        this.error(
          `Forwarded ${forward.exported} in "${file}" must come from ${required}. Received "${forward.source}".`,
        )
      }

      if (isView) {
        const view = analysis.project('view', resolvedSources)

        // Vite's dev server fills missing sourcesContent from disk. A copied route must
        // not include its loader in the inline map sent with a browser module.
        if (!isRsc && this.environment.mode === 'dev') return { code: view.code, map: { mappings: '' } }
        return view
      }

      const component = components.get(file)
      if (component) {
        if (analysis.hasInputSchemas) {
          this.error(
            `Reusable component "${component.file}" receives the current URL inputs; declare schemas on a route.`,
          )
        }

        if (isComponentData(id)) return analysis.project('data')

        return { code: componentFacade(file, component, analysis, isRsc), map: { mappings: '' } }
      }

      // Outside RSC, a route module is only its view.
      if (!isRsc) return { code: exportView(analysis.viewExports, file), map: { mappings: '' } }

      // In RSC, a route module keeps its data functions and re-exports its view as client references.
      const data = analysis.project('data')

      return { code: data.code + '\n' + exportView(analysis.referenceExports, file), map: data.map }
    },
  }
}

/** The plugins that guard environment boundaries and split routes and managed components by export. */
export function routeModules(
  splitModules: ReadonlySet<string>,
  components: ReadonlyMap<string, ComponentFile> = new Map(),
): Plugin[] {
  return [moduleBoundaries(splitModules, components), routeExports(splitModules, components)]
}
