import type * as ESTree from 'oxc-parser'

import type { Binding, Imported, Unsupported } from './route-bindings'
import type { ProjectedModule, ProjectionOptions } from './route-projection'

import { isServerModule } from './module-filenames'
import { middlewareSpecifier } from './module-ids'
import { collectBindings, followAliases } from './route-bindings'
import { emitProjection } from './route-projection'

/** A route has client view exports and data exports that run in RSC. */
type Side = 'view' | 'data'

type ServerExport = 'loader' | 'middleware' | 'actions'

const unidentifiedExportReasons: Record<ServerExport, string> = {
  loader:
    'declare the loader as a function or a static alias to one. Put conditional selection and factory calls inside a function.',
  middleware:
    'cannot identify the middleware. Declare it locally, re-export it by name, or access an imported property by its literal name.',
  actions:
    'cannot identify the actions. Declare them locally, re-export it by name, or access an imported property by its literal name.',
}

const leakedExportReasons: Record<ServerExport, string> = {
  loader:
    'a client export or module initializer references the server loader. Read its result through loaderData instead.',
  middleware:
    'a client export or module initializer references the route middleware. Keep it in the middleware export or a .server module.',
  actions: 'a client export or module initializer references the route actions. Call them through the actions prop.',
}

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

  exportPositions: ReadonlyMap<string, number>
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

  /** An API ancestor shares one middleware instance with the page, including any module-local state. */
  projectAncestor(part: 'middleware' | 'page'): ProjectedModule

  hasMiddleware: boolean

  hasActions: boolean
}

/** Find all the bindings these exports need, including dependencies of dependencies. */
function reachable(roots: Iterable<Binding>) {
  const reached = new Set(roots)

  // Iterating a Set also visits the dependencies we add as we go.
  for (const binding of reached) {
    for (const dependency of binding.dependencies.keys()) reached.add(dependency)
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
  start: number,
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

  return unsupported(unidentifiedExportReasons[exported], start)
}

/**
 * Find which imported values these bindings use. Reading `ns.title` uses one export. Exporting `ns` itself lets
 * a caller read any of them.
 */
function importsReadBy(roots: Binding[], bindings: Set<Binding>, locals: Map<string, Binding>) {
  const imports = new Map<Imported, number>()
  for (const binding of bindings) {
    if (binding.imported && binding.imported.name !== '*') imports.set(binding.imported, binding.start)
  }
  for (const binding of bindings) {
    for (const [dependency, start] of binding.dependencies) {
      if (dependency.imported && dependency.imported.name !== '*') imports.set(dependency.imported, start)
    }
    for (const [read, start] of binding.namespaceReads ?? []) imports.set(read, start)
  }

  for (const root of roots) {
    const imported = followAliases(root, locals)?.imported
    if (imported?.name === '*') imports.set(imported, imports.get(imported) ?? root.start)
  }

  return imports
}

/**
 * Check whether the view can access a server export through a local alias or a second import. Compare resolved
 * module IDs when available so two paths to the same file count as one module.
 */
function serverExportReadByView(
  serverExports: ResolvedServerExport[],
  viewBindings: Set<Binding>,
  viewImports: ReadonlyMap<Imported, number>,
  resolvedSources: ReadonlyMap<string, string> | undefined,
) {
  const moduleId = (source: string) => resolvedSources?.get(source) ?? source

  for (const { exported, aliasChain, forward } of serverExports) {
    const shared = [...aliasChain].find((binding) => viewBindings.has(binding))
    if (shared) {
      // Point to the read in the client code. A direct re-export may share the declaration itself.
      for (const binding of viewBindings) {
        if (aliasChain.has(binding)) continue
        for (const [dependency, start] of binding.dependencies) {
          if (aliasChain.has(dependency)) return { exported, start }
        }
      }
      return { exported, start: shared.start }
    }

    if (forward) {
      for (const [read, start] of viewImports) {
        if ((read.name === '*' || read.name === forward.name) && moduleId(read.source) === moduleId(forward.source)) {
          return { exported, start }
        }
      }
    }
  }
}

/**
 * Share live ESM bindings, keeping their generated aliases private to the two server projections. ESM imports
 * are read-only, so an assignment like `visits++` in the page uses an accessor on the owning module instead.
 * This lets the writer and its view dependencies stay in the page.
 */
function shareLocals(code: string, shared: Map<string, Binding>, page: Set<Binding>) {
  let prefix = '__waypoint'
  while (code.includes(prefix)) prefix += '_'

  const imports: string[] = []
  const aliases: string[] = []
  const accessors: string[] = []
  const positions: number[] = []

  for (const [name, binding] of shared) {
    const alias = prefix + aliases.length
    imports.push(`${alias} as ${name}`)
    aliases.push(`${name} as ${alias}`)

    const updates = binding.writes?.filter(({ writer }) => page.has(writer))
    if (!updates?.length) continue

    for (const update of updates) positions.push(update.start)
    accessors.push(`get ${name}() { return ${name} }, set ${name}(${prefix}) { ${name} = ${prefix} }`)
  }

  let exports = aliases.length ? `\nexport { ${aliases.join(', ')} };\n` : ''
  if (accessors.length) {
    imports.push(prefix)
    exports += `export const ${prefix} = { ${accessors.join(', ')} };\n`
  }
  return { imports, exports, writes: { receiver: prefix, positions } }
}

/**
 * By this point Vite has removed types and compiled JSX. Use the remaining JavaScript bindings to find what each
 * export needs. A local parameter or an object property can have the same name as a server import without using
 * it.
 */
export function analyzeRoute(
  program: ESTree.Program,
  code: string,
  file: string,
  unsupported: Unsupported,
): RouteAnalysis {
  const { locals, bindingsByNode, exportBindings, exportPositions } = collectBindings(program, unsupported)
  const sideEffects = sideEffectBindings(locals, exportBindings)

  // A server-only layout has no client exports to protect. Its loader can come from a factory.
  const serverView = isServerModule(file)
  const serverExports = serverView
    ? []
    : (['loader', 'middleware', 'actions'] as const).flatMap((name) => {
        const binding = exportBindings.get(name)
        return binding ? [resolveServerExport(name, binding, locals, unsupported, exportPositions.get(name)!)] : []
      })
  const forwards = serverExports.flatMap(({ forward }) => (forward ? [forward] : []))

  const serverExportNames = new Set<string>(serverExports.map(({ exported }) => exported))
  const viewExports = [...exportBindings.keys()].filter((name) => !serverExportNames.has(name))

  // Both builds need a callable selector. RSC gets its other view exports from the client reference.
  const dataExports = new Set(serverExportNames)
  if (exportBindings.has('select')) dataExports.add('select')
  const referenceExports = viewExports.filter((name) => name !== 'select')

  const viewRoots = viewExports.map((name) => exportBindings.get(name)!)
  const viewBindings = reachable([...sideEffects, ...viewRoots])
  const viewImports = forwards.length ? importsReadBy(viewRoots, viewBindings, locals) : new Map<Imported, number>()

  function emit(retainedBindings: Set<Binding>, exportedNames: Set<string>, options?: ProjectionOptions) {
    const retainedNodes = new Set<ESTree.Node>()

    for (const [node, binding] of bindingsByNode) {
      if (retainedBindings.has(binding)) retainedNodes.add(node)
    }

    return emitProjection(program, code, file, retainedNodes, exportedNames, options)
  }

  /**
   * Give middleware ownership of everything reachable from its export. The page imports shared locals from
   * that projection instead of running their initializers again. In particular, a context key created in a
   * layout must still identify the same value in its loader. Ordinary imports already have ESM identity.
   */
  function projectAncestor(part: 'middleware' | 'page') {
    const middleware = exportBindings.get('middleware')
    if (!middleware) return unsupported('Expected a middleware export on this API route ancestor.', 0)

    const owned = reachable([middleware])
    const names = serverView ? new Set(exportBindings.keys()) : new Set(dataExports)
    const sharedExports = new Set([...names].filter((name) => owned.has(exportBindings.get(name)!)))
    for (const name of sharedExports) names.delete(name)

    const page = reachable([...sideEffects, ...Array.from(names, (name) => exportBindings.get(name)!)])
    const shared = new Map<string, Binding>()
    for (const [name, binding] of locals) {
      if (binding.imported || !owned.has(binding) || !page.has(binding)) continue
      shared.set(name, binding)
      page.delete(binding)
    }

    const { imports, exports: aliases, writes } = shareLocals(code, shared, page)
    if (part === 'middleware') {
      const result = emit(owned, sharedExports, { middlewareOnly: true })
      result.code += aliases
      return result
    }

    const result = emit(page, names, { writes })
    const source = JSON.stringify(middlewareSpecifier(file))
    if (imports.length) result.code += `\nimport { ${imports.join(', ')} } from ${source};`
    const exports = [...sharedExports].map((name) => JSON.stringify(name))
    result.code += `\nexport { ${exports.join(', ')} } from ${source};\n`
    return result
  }

  /** Before emitting client code, check that none of its bindings use a server export. */
  function project(side: Side, resolvedSources?: ReadonlyMap<string, string>) {
    if (side === 'view') {
      const leaked = serverExportReadByView(serverExports, viewBindings, viewImports, resolvedSources)

      if (leaked) unsupported(leakedExportReasons[leaked.exported], leaked.start)

      return emit(viewBindings, new Set(viewExports))
    }

    const dataRoots = Array.from(dataExports, (name) => exportBindings.get(name)!)
    return emit(reachable([...sideEffects, ...dataRoots]), dataExports)
  }

  return {
    viewExports,
    referenceExports,
    forwards,
    viewImports: [...viewImports.keys()],
    exportPositions,
    project,
    projectAncestor,
    hasMiddleware: exportBindings.has('middleware'),
    hasActions: exportBindings.has('actions'),
  }
}
