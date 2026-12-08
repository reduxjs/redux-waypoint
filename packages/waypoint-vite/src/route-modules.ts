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
export const serverHelperFile = /\.server\.[cm]?[jt]s$/

/** These Vite queries can expose the original module before Waypoint splits its exports. */
const assetQuery = /(?:^|&)(?:raw|url|inline|worker|sharedworker)(?:[=&]|$)/

function exportView(names: string[], file: string) {
  const specifier = JSON.stringify(clientViewSpecifier(`./${basename(file)}`))

  return `export { ${names.map((name) => JSON.stringify(name)).join(', ')} } from ${specifier};\n`
}

/**
 * Generate the module that JSX callers import. In RSC its default component uses the current request's renderer.
 * In SSR and the browser it uses the client view.
 */
function componentFacade(file: string, component: ComponentFile, analysis: RouteAnalysis, server: boolean) {
  const localFile = './' + basename(file)
  const componentKey = JSON.stringify(component.file)
  const loading = !component.loader ? 'none' : component.props ? 'browser' : 'server'
  const names = server ? analysis.referenceExports : analysis.viewExports
  const namedViewExports = exportView(
    names.filter((name) => name !== 'default'),
    file,
  )

  if (server) {
    return [
      `import { serverComponent } from ${JSON.stringify(runtimeModulePath('component-request.tsx'))}`,
      `export * from ${JSON.stringify(componentDataSpecifier(localFile))}`,
      `export default serverComponent(${componentKey})`,
      namedViewExports,
    ].join('\n')
  }

  return [
    `import { bindComponent } from ${JSON.stringify(runtimeModulePath('component-view.tsx'))}`,
    `import * as view from ${JSON.stringify(clientViewSpecifier(localFile))}`,
    `export default bindComponent(${componentKey}, view, ${JSON.stringify(loading)})`,
    namedViewExports,
  ].join('\n')
}

/** Vite invokes this transform after lowering TypeScript and JSX. The binding analysis only needs the JavaScript AST. */
export function parseRoute(code: string, file: string) {
  const parsed = parseSync(file, code, { lang: 'js', sourceType: 'module', preserveParens: false })

  if (parsed.errors.length) throw new Error(`Cannot separate route "${file}": ${parsed.errors[0]!.message}`)

  return analyzeRoute(parsed.program, code, file)
}

export interface ResolvedRouteFiles {
  /** Look up the resolved module ID by the filename used in the route manifest. */
  byFilename: ReadonlyMap<string, string>
  /** Routes that can render on the client. Explicit `.server` modules render only on the server. */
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

function isRouteSchema(name: string) {
  return name === 'params' || name === 'search'
}

function isSchemaExport(exported: ForwardedExport['exported']) {
  return isRouteSchema(exported) || exported === 'props'
}

/**
 * A registered route is split by export. Other modules execute as a whole if
 * the client imports them, so only forward across a known server or shared-schema boundary.
 */
function canForward({ exported, name, nested }: ForwardedExport, target: string, splitModules: ReadonlySet<string>) {
  if (serverFile.test(target)) return true

  if (splitModules.has(target)) {
    if (nested) return false
    return isRouteSchema(exported) ? isRouteSchema(name) : name === exported
  }

  return isSchemaExport(exported) && schemaFile.test(target)
}

function allowedForwardSources(exported: ForwardedExport['exported']) {
  if (exported === 'props')
    return 'a .server module, a shared .schema module, or the props of another managed component'

  return isSchemaExport(exported)
    ? 'a .server module, a shared .schema module, or a schema export of another registered route'
    : `a .server module or the ${exported} of another registered route`
}

/**
 * A dev request can arrive after a component gains a loader but before Vite restarts. Check the file's exports
 * before serving its source to the browser.
 */
function isUnregisteredComponent(root: string, file: string, splitModules: ReadonlySet<string>) {
  if (splitModules.has(file)) return false
  if (!containsPath(join(root, 'components'), file) || !isComponentSource(file)) return false

  const segments = normalizePath(relative(root, file)).split('/')
  if (segments.some((segment) => isIgnoredEntry(segment))) return false

  return existsSync(file) && componentExports(file) !== undefined
}

/**
 * Check which modules each Vite environment can load. A client import must never expose a loader or the original
 * source of a split module.
 */
function moduleBoundaries(splitModules: ReadonlySet<string>, components: ReadonlyMap<string, ComponentFile>): Plugin {
  return {
    name: 'waypoint:module-boundaries',
    enforce: 'pre',

    resolveId(source, importer) {
      if (this.environment.name === 'client' && isBuiltin(source)) {
        this.error(`Node built-in "${source}" imported in the client environment by "${importer}".`)
      }
    },

    /** Check the request before Vite can serve a server-only file or treat the source as an asset. */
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

    /** Keep the source mappings, but omit the full source text. It can include a server loader. */
    outputOptions(output) {
      // A route sourcemap can contain its entire .tsx file, including the removed loader.
      // Keep the browser's filename/position mappings without embedding original source text.
      if (this.environment.name === 'client' && splitModules.size) return { ...output, sourcemapExcludeSources: true }
    },
  }
}

/** Build the version of each route or managed component that this environment can use. */
function routeExports(splitModules: ReadonlySet<string>, components: ReadonlyMap<string, ComponentFile>): Plugin {
  return {
    name: 'waypoint:route-exports',

    /** Check re-exports before generating the module so an indirect import can't expose a server export. */
    async transform(code, id) {
      const [file = ''] = id.split('?')
      if (!splitModules.has(file)) return

      const analysis = parseRoute(code, file)
      const isView = isClientView(id, splitModules)
      const isRsc = this.environment.name === 'rsc'

      // Relative paths and Vite aliases can refer to the same file. Compare resolved IDs when checking
      // re-exports against imports the client view uses.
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

        // Component loaders start during rendering, after the response status is sent.
        if (analysis.hasMiddleware) {
          this.error(
            `Reusable component "${component.file}" cannot export middleware; declare it on the route that renders the component.`,
          )
        }

        // An action belongs to a route node, which the browser names when it calls the action.
        if (analysis.hasActions) {
          this.error(
            `Reusable component "${component.file}" cannot export actions; declare them on the route that renders the component.`,
          )
        }

        // A component's loader starts while the page renders, and returns data only for the component's own view.
        if (analysis.hasLoaderResponse) {
          this.error(
            `Reusable component "${component.file}" cannot export loaderResponse; only a route's loader can choose the response.`,
          )
        }

        // The schema decides which props may start the loader, so without a loader it has nothing to admit.
        if (analysis.hasProps && !analysis.hasLoader) {
          this.error(`Reusable component "${component.file}" exports props but no loader to load with them.`)
        }

        if (isComponentData(id)) return analysis.project('data')

        return { code: componentFacade(file, component, analysis, isRsc), map: { mappings: '' } }
      }

      // Only a managed component has caller props for a schema to check.
      if (analysis.hasProps) {
        this.error(`Route "${file}" cannot export props; only managed components receive caller props.`)
      }

      // SSR and browser imports get the route's view exports.
      if (!isRsc) return { code: exportView(analysis.viewExports, file), map: { mappings: '' } }

      // RSC can call the data functions directly. Its view exports are client references.
      const data = analysis.project('data')

      return { code: data.code + '\n' + exportView(analysis.referenceExports, file), map: data.map }
    },
  }
}

export function routeModules(
  splitModules: ReadonlySet<string>,
  components: ReadonlyMap<string, ComponentFile> = new Map(),
): Plugin[] {
  return [moduleBoundaries(splitModules, components), routeExports(splitModules, components)]
}
