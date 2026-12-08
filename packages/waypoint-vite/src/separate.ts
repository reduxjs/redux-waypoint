import type * as ESTree from 'oxc-parser'

import type { Binding, Imported, Unsupported } from './route-bindings'
import type { ProjectedModule } from './route-projection'

import { collectBindings, followAliases } from './route-bindings'
import { emitProjection } from './route-projection'

/** A route has client view exports and data exports that run in RSC. */
type Side = 'view' | 'data'

type ServerExport = 'loader' | 'loaderResponse' | 'middleware' | 'actions' | 'params' | 'search' | 'props'

const unidentifiedExportReasons: Record<ServerExport, string> = {
  loader:
    'declare the loader as a function or a static alias to one. Put conditional selection and factory calls inside a function.',
  loaderResponse: "cannot identify loaderResponse. Declare it locally, as in export const loaderResponse = 'blocking'.",
  middleware:
    'cannot identify the middleware. Declare it locally, forward a named binding, or use a static namespace member.',
  actions:
    'cannot identify the actions. Declare them locally, forward a named binding, or use a static namespace member.',
  params:
    'cannot identify the params schema. Declare it locally, forward a named binding, or use a static namespace member.',
  search:
    'cannot identify the search schema. Declare it locally, forward a named binding, or use a static namespace member.',
  props:
    'cannot identify the props schema. Declare it locally, forward a named binding, or use a static namespace member.',
}

const leakedExportReasons: Record<ServerExport, string> = {
  loader: 'a client export or module initializer references the server loader.',
  loaderResponse: 'a client export or initializer references loaderResponse, which only the server reads.',
  middleware: 'a client export or module initializer references the route middleware.',
  actions: 'a client export or module initializer references the route actions. Call them through the actions prop.',
  params: 'a client export or initializer references the params schema. Use the parsed module inputs.',
  search: 'a client export or initializer references the search schema. Use the parsed module inputs.',
  props: "a client export or initializer references the props schema. Views receive the caller's props.",
}

/** The exports that only the server reads. RSC imports the route's other exports as client references. */
const serverExportNames = [
  'loader',
  'loaderResponse',
  'middleware',
  'actions',
  'params',
  'search',
  'props',
] as const satisfies readonly ServerExport[]

/**
 * A server export can refer to a value from another file. Vite checks that file after resolving the import.
 * `nested` means the value is a property of a named import, as in `export const loader = group.loader`.
 */
export type ForwardedExport = Imported & { exported: ServerExport; nested: boolean }

/** Every name in `aliasChain` refers to the same server export. The client view must not use any of those names. */
type ResolvedServerExport = { exported: ServerExport; aliasChain: Set<Binding>; forward?: ForwardedExport }

export interface RouteAnalysis {
  /** Names available to the client, including `select`. */
  viewExports: string[]

  /** Views that RSC imports as client references. RSC uses its own callable copy of `select`. */
  referenceExports: string[]

  forwards: ForwardedExport[]

  /**
   * Imports to check against forwarded server exports. There is nothing to check when all server exports are
   * local.
   */
  viewImports: Imported[]

  /**
   * Generate the client view or server data module. Use resolved IDs to catch a client reference to the same
   * server export through a different import path.
   */
  project(side: Side, resolvedSources?: ReadonlyMap<string, string>): ProjectedModule

  hasInputSchemas: boolean

  hasMiddleware: boolean

  hasActions: boolean

  hasLoader: boolean

  hasLoaderResponse: boolean

  hasProps: boolean
}

/** Find all the bindings these exports need, including dependencies of dependencies. */
function reachable(roots: Iterable<Binding>) {
  const reached = new Set(roots)

  // Iterating a Set also visits the dependencies we add as we go.
  for (const binding of reached) {
    for (const dependency of binding.dependencies) reached.add(dependency)
  }

  return reached
}

/**
 * Keep otherwise unused initializers in both builds because running them may set up module state. An unused
 * import can also have side effects. Keep it in both builds only if the module is otherwise unused, so an unused
 * name beside a loader-only import can't pull that module into the browser.
 */
function sideEffectBindings(locals: Map<string, Binding>, exportBindings: Map<string, Binding>) {
  const exportDependencies = reachable(exportBindings.values())
  const initializers = [...locals.values()].filter((binding) => !binding.imported && !exportDependencies.has(binding))

  const retainedAnywhere = reachable([...exportBindings.values(), ...initializers])
  const usedSources = new Set([...retainedAnywhere].map((binding) => binding.imported?.source))
  const unusedImports = [...locals.values()].filter(
    (binding) => binding.imported && !usedSources.has(binding.imported.source),
  )

  return [...initializers, ...unusedImports]
}

/**
 * Find where the exported value comes from. If it's imported, record the source for Vite to check. Helpers used
 * to create the value can still be shared with the view.
 */
function resolveServerExport(
  exported: ServerExport,
  binding: Binding,
  locals: Map<string, Binding>,
  unsupported: Unsupported,
): ResolvedServerExport {
  const aliasChain = new Set<Binding>()
  const value = followAliases(binding, locals, aliasChain)

  // For example, `export { loader } from './data.server'` names the source export directly.
  if (value?.imported && value.imported.name !== '*') {
    return { exported, aliasChain, forward: { exported, ...value.imported, nested: false } }
  }

  // For `const loader = server.loader`, find the import behind `server`.
  if (value?.alias && typeof value.member === 'string') {
    const container = followAliases(locals.get(value.alias), locals)?.imported

    if (container) {
      const nested = container.name !== '*'
      const name = nested ? container.name : value.member

      return { exported, aliasChain, forward: { exported, source: container.source, name, nested } }
    }
  }

  // A local loader must be identifiable as a function. A factory or conditional could return a function the view
  // also uses.
  if (value && !value.imported && !value.alias && (exported !== 'loader' || value.callable)) {
    return { exported, aliasChain }
  }

  return unsupported(unidentifiedExportReasons[exported])
}

/**
 * Find which imported values these bindings use. Reading `ns.title` uses one export. Exporting `ns` itself lets
 * a caller read any of them.
 */
function importsReadBy(roots: Binding[], bindings: Set<Binding>, locals: Map<string, Binding>) {
  const imports = new Set<Imported>()

  for (const binding of bindings) {
    if (binding.imported && binding.imported.name !== '*') imports.add(binding.imported)
    for (const read of binding.namespaceReads ?? []) imports.add(read)
  }

  for (const root of roots) {
    const imported = followAliases(root, locals)?.imported
    if (imported?.name === '*') imports.add(imported)
  }

  return [...imports]
}

/**
 * Check whether the view can access a server export through a local alias or a second import. Compare resolved
 * module IDs when available so two paths to the same file count as one module.
 */
function serverExportReadByView(
  serverExports: ResolvedServerExport[],
  viewBindings: Set<Binding>,
  viewImports: Imported[],
  resolvedSources: ReadonlyMap<string, string> | undefined,
) {
  const moduleId = (source: string) => resolvedSources?.get(source) ?? source

  return serverExports.find(({ aliasChain, forward }) => {
    const readsValue = [...aliasChain].some((binding) => viewBindings.has(binding))
    const readsForward =
      forward &&
      viewImports.some(
        (read) =>
          (read.name === '*' || read.name === forward.name) && moduleId(read.source) === moduleId(forward.source),
      )

    return readsValue || readsForward
  })
}

/**
 * By this point Vite has removed types and compiled JSX. Use the remaining JavaScript bindings to find what each
 * export needs. A local parameter or an object property can have the same name as a server import without using
 * it.
 */
export function analyzeRoute(program: ESTree.Program, code: string, file: string): RouteAnalysis {
  function unsupported(reason: string): never {
    throw new Error(`Cannot separate route "${file}": ${reason}`)
  }

  const { locals, bindingsByNode, exportBindings } = collectBindings(program, unsupported)
  const sideEffects = sideEffectBindings(locals, exportBindings)

  const serverExports = serverExportNames.flatMap((name) => {
    const binding = exportBindings.get(name)
    return binding ? [resolveServerExport(name, binding, locals, unsupported)] : []
  })
  const forwards = serverExports.flatMap(({ forward }) => (forward ? [forward] : []))

  const presentServerExports = new Set<string>(serverExports.map(({ exported }) => exported))
  const viewExports = [...exportBindings.keys()].filter((name) => !presentServerExports.has(name))

  // Both builds need a callable selector. RSC gets its other view exports from the client reference.
  const dataExports = new Set(presentServerExports)
  if (exportBindings.has('select')) dataExports.add('select')
  const referenceExports = viewExports.filter((name) => name !== 'select')

  const viewRoots = viewExports.map((name) => exportBindings.get(name)!)
  const viewBindings = reachable([...sideEffects, ...viewRoots])
  const viewImports = forwards.length ? importsReadBy(viewRoots, viewBindings, locals) : []

  function emit(retainedBindings: Set<Binding>, exportedNames: Set<string>) {
    const retainedNodes = new Set<ESTree.Node>()

    for (const [node, binding] of bindingsByNode) {
      if (retainedBindings.has(binding)) retainedNodes.add(node)
    }

    return emitProjection(program, code, file, retainedNodes, exportedNames)
  }

  /** Before emitting client code, check that none of its bindings use a server export. */
  function project(side: Side, resolvedSources?: ReadonlyMap<string, string>) {
    if (side === 'view') {
      const leaked = serverExportReadByView(serverExports, viewBindings, viewImports, resolvedSources)

      if (leaked) unsupported(leakedExportReasons[leaked.exported])

      return emit(viewBindings, new Set(viewExports))
    }

    const dataRoots = Array.from(dataExports, (name) => exportBindings.get(name)!)
    return emit(reachable([...sideEffects, ...dataRoots]), dataExports)
  }

  return {
    viewExports,
    referenceExports,
    forwards,
    viewImports,
    project,
    hasInputSchemas: exportBindings.has('params') || exportBindings.has('search'),
    hasMiddleware: exportBindings.has('middleware'),
    hasActions: exportBindings.has('actions'),
    hasLoader: exportBindings.has('loader'),
    hasLoaderResponse: exportBindings.has('loaderResponse'),
    hasProps: exportBindings.has('props'),
  }
}
