import type { Plugin, ResolvedConfig, Rolldown } from 'vite'

import type { ModuleDirectory, ReadBuildModules } from './build-state'
import type { ComponentFile } from './component-files'
import type { Unsupported } from './route-bindings'
import type { ForwardedExport, RouteAnalysis } from './separate'

import { existsSync, realpathSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, relative, resolve } from 'node:path'
import { normalizePath, parseSync } from 'vite'

import { componentExports, isComponentSource } from './component-files'
import { moduleDiagnostic } from './diagnostics'
import { routeModuleName } from './discovery'
import { clientViewSpecifier, componentDataSpecifier, parseModuleId, runtimeModulePath } from './module-ids'
import { containsPath, isIgnoredEntry, physicalPath } from './route-paths'
import { analyzeRoute } from './separate'

const schemaFile = /\.schema\.[cm]?[jt]sx?$/

export const serverFile = /\.server\.[cm]?[jt]sx?$/

export const serverHelperFile = /\.server\.[cm]?[jt]s$/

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
  const names = server ? analysis.referenceExports : analysis.viewExports
  const namedViewExports = exportView(
    names.filter((name) => name !== 'default'),
    file,
  )

  if (server) {
    return [
      `import { serverComponent } from ${JSON.stringify(runtimeModulePath('rsc/component-request.tsx'))}`,
      `export * from ${JSON.stringify(componentDataSpecifier(localFile))}`,
      `export default serverComponent(${componentKey})`,
      namedViewExports,
    ].join('\n')
  }

  // All builds use the discovered export names. Core checks the evaluated data exports before admitting requests.
  const loading = !component.loader ? 'none' : component.props ? 'browser' : 'server'

  return [
    `import { bindComponent } from ${JSON.stringify(runtimeModulePath('shared/component-view.tsx'))}`,
    `import * as view from ${JSON.stringify(clientViewSpecifier(localFile))}`,
    `export default bindComponent(${componentKey}, view, ${JSON.stringify(loading)})`,
    namedViewExports,
  ].join('\n')
}

/** Vite invokes this transform after lowering TypeScript and JSX. The binding analysis only needs the JavaScript AST. */
export function parseRoute(
  code: string,
  file: string,
  unsupported: Unsupported = (reason, start) => {
    const diagnostic = moduleDiagnostic(`Cannot separate route module "${file}": ${reason}`, file, code, start)

    throw Object.assign(new Error(diagnostic.message), diagnostic)
  },
) {
  const parsed = parseSync(file, code, { lang: 'js', sourceType: 'module', preserveParens: false })

  const error = parsed.errors[0]
  if (error) unsupported(error.message, error.labels[0]?.start ?? 0)

  return analyzeRoute(parsed.program, code, file, unsupported)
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

  const clientIds = new Set<string>()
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
 * An edit can reach Vite before the next scan. A directory link can even point to a new target, so check
 * both paths from the snapshot and the current filesystem. Discovery skips hidden directories and node_modules.
 */
function discoveryRoot(directory: ModuleDirectory, file: string) {
  const root =
    [directory.path, directory.physical].find((path) => containsPath(path, file)) ?? physicalPath(directory.path)
  if (!containsPath(root, file) || normalizePath(relative(root, file)).split('/').some(isIgnoredEntry)) return

  return root
}

function isUnregisteredRoute(directory: ModuleDirectory, file: string) {
  if (routeModuleName(basename(file)) === undefined || serverFile.test(file)) return false
  const root = discoveryRoot(directory, file)
  if (!root || !existsSync(file)) return false

  // Discovery follows the configured directory, but skips symlink entries inside it.
  const discoveredPath = resolve(physicalPath(root), relative(root, file))
  return normalizePath(realpathSync(file)) === normalizePath(discoveredPath)
}

// Vite uses a single stub in production and may qualify its virtual ID with the built-in's name in development.
const browserExternal = /^(?:__vite-browser-external(?:$|:)|browser-external:)/

/** Vite resolves packages and aliases before substituting an empty browser module for a Node built-in. */
function resolveClientImports(prebundling: boolean) {
  return {
    // See the authored specifier before aliases, including an explicit node: import.
    order: 'pre',

    async handler(source, importer, options: Partial<Rolldown.ResolveIdExtraOptions>) {
      if (!source.startsWith('node:')) {
        if (!isBuiltin(source)) return

        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })

        // Excluded dependencies remain imports in the prebundle. Vite checks them in the client graph.
        if (prebundling && resolved?.external) return resolved
        if (resolved && !isBuiltin(resolved.id) && !browserExternal.test(resolved.id)) return resolved
      }

      this.error(
        `Node built-in "${source}" imported in the client environment by "${importer}". Use a browser implementation or move the import to a .server module.`,
      )
    },
  } satisfies Rolldown.Plugin['resolveId']
}

/** The dependency optimizer bundles browser packages separately from the application's Vite module graph. */
function clientImports(): Plugin {
  const prebundleGuard: Rolldown.Plugin = {
    name: 'waypoint:client-imports',
    resolveId: resolveClientImports(true),

    load(id) {
      const { file } = parseModuleId(id)
      if (serverFile.test(file)) this.error(`Server-only module imported in the client environment: ${file}`)
    },
  }

  return {
    name: prebundleGuard.name,
    resolveId: resolveClientImports(false),
    enforce: 'pre',
    applyToEnvironment: (environment) => environment.name === 'client',

    configEnvironment(name) {
      if (name === 'client') return { optimizeDeps: { rolldownOptions: { plugins: [prebundleGuard] } } }
    },
  }
}

/**
 * Check which modules each Vite environment can load. A client import must never expose a loader or the original
 * source of a split module.
 */
function moduleBoundaries(readModules: ReadBuildModules): Plugin {
  return {
    name: 'waypoint:module-boundaries',
    enforce: 'pre',

    /** Check the request before Vite can serve a server-only file or treat the source as an asset. */
    load(id) {
      const { file, isComponentData, isAsset } = parseModuleId(id)
      const { splitModules, components, componentsDir, routesDir } = readModules(this.environment.getTopLevelConfig())
      const environment = this.environment.name
      const isRsc = environment === 'rsc'
      const isDevClientGraph = !isRsc && this.environment.mode === 'dev'

      if (isDevClientGraph && !splitModules.has(file)) {
        if (routesDir && isUnregisteredRoute(routesDir, file)) {
          this.error(`Waiting for Waypoint to register route "${file}".`)
        }

        if (
          isComponentSource(file) &&
          discoveryRoot(componentsDir, file) &&
          existsSync(file) &&
          componentExports(file)
        ) {
          this.error(`Waiting for Waypoint to register managed component "${file}".`)
        }
      }

      if (!isRsc && components.has(file) && isComponentData) {
        this.error('Managed component data is only available on the server.')
      }

      // The suffix marks an app's server-only modules. A dependency can use it for the Node build that SSR loads.
      const isDependencyBuild = environment === 'ssr' && file.includes('/node_modules/')

      if (!isRsc && !isDependencyBuild && serverFile.test(file)) {
        this.error(`Server-only module imported in the ${environment} environment: ${file}`)
      }

      // Vite's asset loaders can otherwise publish the original file before JS transforms run.
      if (isAsset && splitModules.has(file)) {
        this.error(`Cannot import Waypoint ${components.has(file) ? 'component' : 'route'} "${file}" as an asset.`)
      }
    },

    /** Keep the source mappings, but omit the full source text. It can include a server loader. */
    outputOptions(output) {
      // A route sourcemap can contain its entire .tsx file, including the removed loader.
      // Keep the browser's filename/position mappings without embedding original source text.
      if (this.environment.name === 'client' && readModules(this.environment.getTopLevelConfig()).splitModules.size) {
        return { ...output, sourcemapExcludeSources: true }
      }
    },
  }
}

/** Build the version of each route or managed component that this environment can use. */
function routeExports(readModules: ReadBuildModules): Plugin {
  return {
    name: 'waypoint:route-exports',

    /** Check re-exports before generating the module so an indirect import can't expose a server export. */
    async transform(code, id) {
      const { splitModules, components } = readModules(this.environment.getTopLevelConfig())
      const { file, isClientView, isComponentData } = parseModuleId(id)
      if (!splitModules.has(file)) return

      const component = components.get(file)
      const moduleLabel = component ? `managed component "${component.file}"` : `route module "${file}"`

      const unsupported: Unsupported = (reason, start) => {
        const { generated, loc, frame, message } = moduleDiagnostic(
          `Cannot separate ${moduleLabel}: ${reason}`,
          file,
          code,
          start,
          { ...this.getCombinedSourcemap(), version: 3 },
        )

        // Vite traces the location in dev, but both environments otherwise build the frame from the lowered JS.
        return this.error({
          message,
          id: file,

          // Bundlers may display the virtual view ID. Include an editor location for the underlying source.
          frame: id === loc.file ? frame : `${loc.file}:${loc.line}:${loc.column + 1}\n${frame}`,
          loc: this.environment.mode === 'dev' ? { file, ...generated } : loc,
        })
      }

      const analysis = parseRoute(code, file, unsupported)

      function invalidExport(name: string, reason: string): never {
        return unsupported(reason, analysis.exportPositions.get(name)!)
      }

      const isRsc = this.environment.name === 'rsc'

      // Relative paths and Vite aliases can refer to the same file. Compare resolved IDs when checking
      // re-exports against imports the client view uses.
      const sources = new Set(analysis.forwards.map(({ source }) => source))
      if (isClientView) {
        for (const read of analysis.viewImports) sources.add(read.source)
      }

      const resolvedSources = new Map<string, string>()
      for (const source of sources) {
        const resolved = await this.resolve(source, file)
        if (resolved) resolvedSources.set(source, parseModuleId(resolved.id).file)
      }

      for (const forward of analysis.forwards) {
        const target = resolvedSources.get(forward.source)
        if (target && canForward(forward, target, splitModules)) continue

        const required = allowedForwardSources(forward.exported)

        invalidExport(
          forward.exported,
          `Forwarded ${forward.exported} must come from ${required}. Received "${forward.source}".`,
        )
      }

      if (isClientView) {
        const view = analysis.project('view', resolvedSources)

        // Vite's dev server fills missing sourcesContent from disk. A copied route must
        // not include its loader in the inline map sent with a browser module.
        if (!isRsc && this.environment.mode === 'dev') return { code: view.code, map: { mappings: '' } }
        return view
      }

      if (component) {
        if (analysis.hasInputSchemas) {
          invalidExport(
            analysis.exportPositions.has('params') ? 'params' : 'search',
            'Managed components receive the current URL inputs. Declare params and search schemas on a route.',
          )
        }

        // Component loaders start during rendering, after the response status is sent.
        if (analysis.hasMiddleware) {
          invalidExport('middleware', 'Declare middleware on the route that renders this component.')
        }

        // An action belongs to a route node, which the browser names when it calls the action.
        if (analysis.hasActions) {
          invalidExport('actions', 'Declare actions on the route that renders this component.')
        }

        // The schema decides which props may start the loader, so without a loader it has nothing to admit.
        if (analysis.hasProps && !analysis.hasLoader) {
          invalidExport('props', 'A props schema requires a loader. Export a loader or remove the schema.')
        }

        if (isComponentData) return analysis.project('data')

        return { code: componentFacade(file, component, analysis, isRsc), map: { mappings: '' } }
      }

      // Only a managed component has caller props for a schema to check.
      if (analysis.hasProps) {
        invalidExport('props', 'Only managed components receive caller props. Remove the props export from this route.')
      }

      // SSR and browser imports get the route's view exports.
      if (!isRsc) return { code: exportView(analysis.viewExports, file), map: { mappings: '' } }

      // RSC can call the data functions directly. Its view exports are client references.
      const data = analysis.project('data')

      return { code: data.code + '\n' + exportView(analysis.referenceExports, file), map: data.map }
    },
  }
}

export function routeModules(readModules: ReadBuildModules): Plugin[] {
  return [clientImports(), moduleBoundaries(readModules), routeExports(readModules)]
}
