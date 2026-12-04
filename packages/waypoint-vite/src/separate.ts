import type * as ESTree from 'oxc-parser'

import type { Binding, Imported, Unsupported } from './route-bindings'
import type { ProjectedModule } from './route-projection'

import { collectBindings, followAliases } from './route-bindings'
import { emitProjection } from './route-projection'

/** The client view of a route module, or the server data that the RSC environment uses. */
type Side = 'view' | 'data'

/** Route exports that must stay out of the client view. */
type ServerExport = 'loader' | 'params' | 'search'

/**
 * A server export whose value comes from another module. The plugin checks that the module may provide it.
 * `nested` marks a value read from inside a named export, as in `export const loader = group.loader`.
 */
export type ForwardedExport = Imported & { exported: ServerExport; nested: boolean }

/**
 * A server export traced through its aliases. `aliasChain` runs from the exported binding to the one holding the
 * value, and the view must not reach any of them.
 */
type ResolvedServerExport = { exported: ServerExport; aliasChain: Set<Binding>; forward?: ForwardedExport }

/** How a route module's exports divide between its client view and its server data. */
export interface RouteAnalysis {
  /** Every export except the server exports. */
  viewExports: string[]

  /** The view exports that the RSC module takes from the client reference. It calls `select` from the data instead. */
  referenceExports: string[]

  /** Server exports whose values come from other modules. */
  forwards: ForwardedExport[]

  /** The imports the view may read, to compare with `forwards` by resolved module. Empty when nothing is forwarded. */
  viewImports: Imported[]

  /**
   * Emit one side of the route. `resolvedSources` maps import sources to resolved module IDs, so that a view
   * importing a forwarded module through another specifier is still caught. Throws if the view could read a
   * server export.
   */
  project(side: Side, resolvedSources?: ReadonlyMap<string, string>): ProjectedModule

  /** Whether the route declares a `params` or `search` schema. */
  hasInputSchemas: boolean
}

/** The roots and every binding they depend on, directly or indirectly. */
function reachable(roots: Iterable<Binding>) {
  const reached = new Set(roots)

  // A Set iterator also visits entries added during iteration.
  for (const binding of reached) {
    for (const dependency of binding.dependencies) reached.add(dependency)
  }

  return reached
}

/**
 * Bindings that no export reaches, which both projections keep for their side effects, as with a bare
 * `import './module'`. A local initializer may set up module state. An import is only kept this way when nothing
 * uses its module: a loader-only import owns its module even if the same statement also lists unused specifiers.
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
 * Trace a server export to the binding holding its value, separately from the bindings needed to evaluate it.
 * A value imported from another module becomes a forward.
 */
function resolveServerExport(
  exported: ServerExport,
  binding: Binding,
  locals: Map<string, Binding>,
  unsupported: Unsupported,
): ResolvedServerExport {
  const aliasChain = new Set<Binding>()
  const value = followAliases(binding, locals, aliasChain)

  // A named import or re-export, as in `export { loader } from './data.server'`.
  if (value?.imported && value.imported.name !== '*') {
    return { exported, aliasChain, forward: { exported, ...value.imported, nested: false } }
  }

  // A static member of an import, as in `const loader = server.loader`.
  if (value?.alias && typeof value.member === 'string') {
    const container = followAliases(locals.get(value.alias), locals)?.imported

    if (container) {
      const nested = container.name !== '*'
      const name = nested ? container.name : value.member

      return { exported, aliasChain, forward: { exported, source: container.source, name, nested } }
    }
  }

  // A value declared in this module. An opaque loader expression could select an implementation that the view
  // also uses, so the loader itself must be a function.
  if (value && !value.imported && !value.alias && (exported !== 'loader' || value.callable)) {
    return { exported, aliasChain }
  }

  return unsupported(
    exported === 'loader'
      ? 'declare the loader as a function or a static alias to one. Put conditional selection and factory calls inside a function.'
      : `cannot identify the ${exported} schema. Declare it locally, forward a named binding, or use a static namespace member.`,
  )
}

/**
 * The other modules' exports that the given bindings may read. Retaining a namespace import does not imply
 * reading every one of its exports, but a namespace exposed as one of the roots can be inspected by its consumer.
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
 * The first server export the view could read, either through a binding on its alias chain or through an import
 * of the export it forwards. Sources are compared by resolved module ID when known, since relative paths and Vite
 * aliases can name the same module.
 */
function serverExportReadByView(
  serverExports: ResolvedServerExport[],
  viewBindings: Set<Binding>,
  viewImports: Imported[],
  resolvedSources: ReadonlyMap<string, string> | undefined,
) {
  /** The resolved module ID of an import source, or the source itself when it was not resolved. */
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
 * Work out which top-level bindings a route module's client view and server data each retain.
 *
 * Vite has stripped types and lowered JSX at this point. Resolve identifiers in that JavaScript so function
 * parameters, block declarations and property names cannot accidentally retain a loader import with the same
 * spelling.
 */
export function analyzeRoute(program: ESTree.Program, code: string, file: string): RouteAnalysis {
  /** Throw the "Cannot separate route" error for this file, explaining why with `reason`. */
  function unsupported(reason: string): never {
    throw new Error(`Cannot separate route "${file}": ${reason}`)
  }

  const { locals, bindingsByNode, exportBindings } = collectBindings(program, unsupported)
  const sideEffects = sideEffectBindings(locals, exportBindings)

  const serverExports = (['loader', 'params', 'search'] as const).flatMap((name) => {
    const binding = exportBindings.get(name)
    return binding ? [resolveServerExport(name, binding, locals, unsupported)] : []
  })
  const forwards = serverExports.flatMap(({ forward }) => (forward ? [forward] : []))

  const serverExportNames = new Set<string>(serverExports.map(({ exported }) => exported))
  const viewExports = [...exportBindings.keys()].filter((name) => !serverExportNames.has(name))

  // The view and the data both export `select`. The RSC module calls the selector from its data
  // and takes every other view export from the client reference.
  const dataExports = new Set(serverExportNames)
  if (exportBindings.has('select')) dataExports.add('select')
  const referenceExports = viewExports.filter((name) => name !== 'select')

  const viewRoots = viewExports.map((name) => exportBindings.get(name)!)
  const viewBindings = reachable([...sideEffects, ...viewRoots])
  const viewImports = forwards.length ? importsReadBy(viewRoots, viewBindings, locals) : []

  /** Emit the declaring nodes of the retained bindings, exporting only `exportedNames`. */
  function emit(retainedBindings: Set<Binding>, exportedNames: Set<string>) {
    const retainedNodes = new Set<ESTree.Node>()

    for (const [node, binding] of bindingsByNode) {
      if (retainedBindings.has(binding)) retainedNodes.add(node)
    }

    return emitProjection(program, code, file, retainedNodes, exportedNames)
  }

  /** Emit the view or data side of the route, rejecting a view that could read a server export. */
  function project(side: Side, resolvedSources?: ReadonlyMap<string, string>) {
    if (side === 'view') {
      const leaked = serverExportReadByView(serverExports, viewBindings, viewImports, resolvedSources)

      if (leaked) {
        unsupported(
          leaked.exported === 'loader'
            ? 'a client export or module initializer references the server loader.'
            : `a client export or initializer references the ${leaked.exported} schema. Use the parsed module inputs.`,
        )
      }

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
  }
}
