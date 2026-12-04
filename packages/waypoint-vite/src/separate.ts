import type * as ESTree from 'oxc-parser'

import MagicString from 'magic-string'
import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'

type Side = 'view' | 'data'
type ServerExport = 'loader' | 'params' | 'search'
type Imported = { source: string; name: string }

export type ForwardedExport = Imported & { exported: ServerExport; nested: boolean }

type Binding = {
  dependencies: Set<Binding>
  alias?: string
  member?: string | null
  callable?: boolean
  imported?: Imported
  namespaceReads?: Set<Imported>
}
type Target = Binding | string
type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>
type Span = { start: number; end: number }

function isFunction(node: ESTree.Node): node is ESTree.Function | ESTree.ArrowFunctionExpression {
  return (
    node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'
  )
}

function exportName(name: ESTree.ModuleExportName) {
  return name.type === 'Identifier' ? name.name : name.value
}

/** Remove omitted elements and their commas without shifting the surviving source positions. */
function pruneList<T extends Span>(output: MagicString, items: T[], retained: Set<T>) {
  let previous: Span | undefined
  let firstOmitted: Span | undefined

  for (const item of items) {
    if (retained.has(item)) {
      if (firstOmitted) output.remove(firstOmitted.start, item.start)
      firstOmitted = undefined
      previous = item
    } else {
      firstOmitted ??= item
    }
  }

  if (firstOmitted && previous) output.remove(previous.end, items.at(-1)!.end)
}

function pruneImport(
  code: string,
  output: MagicString,
  statement: ESTree.ImportDeclaration,
  kept: ESTree.ImportDeclarationSpecifier[],
) {
  if (kept.length === statement.specifiers.length) return
  if (kept.length === 0) {
    output.remove(statement.start, statement.end)
    return
  }

  // The default, namespace and braced clauses have different separators. Keep
  // the original source literal and any import attributes following it.
  const ordinary: string[] = []
  const named: string[] = []

  for (const specifier of kept) {
    const source = code.slice(specifier.start, specifier.end)

    if (specifier.type === 'ImportSpecifier') named.push(source)
    else ordinary.push(source)
  }

  if (named.length) ordinary.push(`{ ${named.join(', ')} }`)
  output.overwrite(statement.start, statement.source.start, `import ${ordinary.join(', ')} from `)
}

function staticKey(key: ESTree.Node, computed: boolean) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return null
}

/** An unknown key, rest pattern, or escaping namespace can expose any export. */
function namespaceMembers(node: Identifier, parent: ESTree.Node | null) {
  if (parent?.type === 'MemberExpression' && parent.object === node) {
    return [staticKey(parent.property, parent.computed)]
  }

  const pattern =
    parent?.type === 'VariableDeclarator' && parent.init === node
      ? parent.id
      : parent?.type === 'AssignmentExpression' && parent.right === node
        ? parent.left
        : undefined
  if (pattern?.type === 'ObjectPattern') {
    return pattern.properties.map((prop) => (prop.type === 'Property' ? staticKey(prop.key, prop.computed) : null))
  }
  return [null]
}

/** Follow assignments of the value itself. Its constructor, arguments, and other
 * dependencies can legitimately be shared with the view.
 */
function followAliases(binding: Binding | undefined, locals: Map<string, Binding>, visited = new Set<Binding>()) {
  while (binding && !visited.has(binding)) {
    visited.add(binding)
    if (!binding.alias || binding.member !== undefined) return binding
    binding = locals.get(binding.alias)
  }
}

/** Resolve references against a complete scope tree, including declarations later in the file. */
function collectReads(
  program: ESTree.Program,
  units: Map<ESTree.Node, Binding>,
  recordRead: (owner: Binding, node: Identifier, parent: ESTree.Node | null) => void,
  unsupported: (reason: string) => never,
) {
  const scope = new ScopeTracker({ preserveExitedScopes: true })

  walk(program, { scopeTracker: scope })
  scope.freeze()

  let current: Binding | undefined
  const functions: (ESTree.Function | ESTree.ArrowFunctionExpression)[] = []

  walk(program, {
    scopeTracker: scope,

    enter(node, parent) {
      current = units.get(node) ?? current
      if (isFunction(node)) functions.push(node)
      if (
        functions.length === 0 &&
        (node.type === 'AssignmentExpression' ||
          node.type === 'UpdateExpression' ||
          (node.type === 'UnaryExpression' && node.operator === 'delete'))
      ) {
        unsupported('a top-level mutation could affect another export. Move it into a function or an imported module.')
      }

      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'eval') {
        unsupported('direct eval can read bindings that the route split cannot identify.')
      }
      if (!current || node.type !== 'Identifier' || !isReferenceIdentifier(node, parent)) return

      const owner = scope.getDeclaration(node.name)

      // Body vars aren't visible in parameter initializers. The scope tracker hoists
      // them into its function scope, so reject this collision rather than dropping an outer binding.
      if (
        owner?.type === 'Variable' &&
        owner.variableNode.kind === 'var' &&
        functions.some(
          ({ body }) => body && node.start < body.start && owner.node.start >= body.start && owner.node.end <= body.end,
        )
      ) {
        unsupported(`parameter initializer "${node.name}" conflicts with a function-body var of the same name.`)
      }

      if (owner?.scope === '') recordRead(current, node, parent)
    },

    leave(node) {
      if (isFunction(node)) functions.pop()
      if (units.has(node)) current = undefined
    },
  })
}

/** Edit the original spans to retain source positions and the module's evaluation order. */
function emitProjection(
  program: ESTree.Program,
  code: string,
  file: string,
  retained: Set<ESTree.Node>,
  visible: Set<string>,
) {
  const output = new MagicString(code)
  const declarations: string[] = []

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      pruneImport(
        code,
        output,
        statement,
        statement.specifiers.filter((spec) => retained.has(spec)),
      )
      continue
    }

    if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      const kept = statement.specifiers.filter((spec) => visible.has(exportName(spec.exported)))

      if (kept.length === statement.specifiers.length) continue
      if (!kept.length) output.remove(statement.start, statement.end)
      else pruneList(output, statement.specifiers, new Set(kept))

      continue
    }

    const isDefault = statement.type === 'ExportDefaultDeclaration'
    const isNamed = statement.type === 'ExportNamedDeclaration'
    const declaration = isDefault || isNamed ? statement.declaration! : statement

    if (declaration.type === 'VariableDeclaration') {
      const kept = declaration.declarations.filter((item) => retained.has(item))
      if (!kept.length) {
        output.remove(statement.start, statement.end)
        continue
      }

      pruneList(output, declaration.declarations, new Set(kept))

      if (isNamed) {
        output.remove(statement.start, declaration.start)

        for (const item of kept) {
          if (item.id.type === 'Identifier' && visible.has(item.id.name)) declarations.push(item.id.name)
        }
      }
    } else if (isDefault || declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      if (!retained.has(declaration)) output.remove(statement.start, statement.end)
      else if (isDefault && !visible.has('default')) output.remove(statement.start, declaration.start)
      else if (
        isNamed &&
        (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') &&
        !visible.has(declaration.id!.name)
      ) {
        output.remove(statement.start, declaration.start)
      }
    }
  }

  if (declarations.length) output.append(`\nexport { ${declarations.join(', ')} };\n`)

  return { code: output.toString(), map: output.generateMap({ source: file, hires: true, includeContent: false }) }
}

/** Resolve the exported value separately from the bindings needed to evaluate it. */
function resolveServerExport(
  exported: ServerExport,
  binding: Binding,
  locals: Map<string, Binding>,
  unsupported: (reason: string) => never,
): { exported: ServerExport; bindings: Set<Binding>; forward?: ForwardedExport } {
  const bindings = new Set<Binding>()
  const value = followAliases(binding, locals, bindings)

  if (value?.imported && value.imported.name !== '*') {
    return { exported, bindings, forward: { exported, ...value.imported, nested: false } }
  }

  if (value?.alias && typeof value.member === 'string') {
    const container = followAliases(locals.get(value.alias), locals)?.imported
    if (container) {
      const nested = container.name !== '*'
      const name = nested ? container.name : value.member
      return { exported, bindings, forward: { exported, source: container.source, name, nested } }
    }
  }

  if (value && !value.imported && !value.alias && (exported !== 'loader' || value.callable)) {
    return { exported, bindings }
  }

  return unsupported(
    exported === 'loader'
      ? 'declare the loader as a function or a static alias to one. Put conditional selection and factory calls inside a function.'
      : `cannot identify the ${exported} schema. Declare it locally, forward a named binding, or use a static namespace member.`,
  )
}

/** Collect every module-level declaration before linking reads and local re-exports,
 * which may refer to a binding declared later in the file.
 */
function collectBindings(program: ESTree.Program, unsupported: (reason: string) => never) {
  const locals = new Map<string, Binding>()
  const exports = new Map<string, Target>()
  const units = new Map<ESTree.Node, Binding>()
  const external = new Map<string, Binding & { imported: Imported }>()

  function declare(local: string, entry: Binding) {
    if (locals.has(local)) unsupported(`multiple top-level declarations of "${local}".`)
    locals.set(local, entry)
  }

  function binding(node: ESTree.Node, local?: string) {
    const entry: Binding = { dependencies: new Set() }

    if (local) declare(local, entry)
    units.set(node, entry)

    return entry
  }

  // A named re-export and an import of the same symbol denote the same binding.
  function externalBinding(source: string, name: string) {
    const key = JSON.stringify([source, name])
    let entry = external.get(key)

    if (!entry) {
      entry = { dependencies: new Set(), imported: { source, name } }
      external.set(key, entry)
    }

    return entry
  }

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const spec of statement.specifiers) {
        const name =
          spec.type === 'ImportSpecifier'
            ? exportName(spec.imported)
            : spec.type === 'ImportDefaultSpecifier'
              ? 'default'
              : '*'
        const entry = externalBinding(statement.source.value, name)

        declare(spec.local.name, entry)
        units.set(spec, entry)
      }

      continue
    }

    if (statement.type === 'ExportAllDeclaration') unsupported('use explicit named re-exports in place of export *.')

    if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      for (const spec of statement.specifiers) {
        const local = exportName(spec.local)
        exports.set(
          exportName(spec.exported),
          statement.source ? externalBinding(statement.source.value, local) : local,
        )
      }
      continue
    }

    const isDefault = statement.type === 'ExportDefaultDeclaration'
    const isNamed = statement.type === 'ExportNamedDeclaration'
    const declaration = isDefault || isNamed ? statement.declaration! : statement

    if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      const name = declaration.id?.name
      const entry = binding(declaration, name)

      entry.callable = declaration.type === 'FunctionDeclaration'

      if (isDefault) exports.set('default', entry)
      else if (isNamed && name) exports.set(name, entry)
    } else if (isDefault) {
      const entry = binding(declaration)

      if (declaration.type === 'Identifier') entry.alias = declaration.name

      exports.set('default', entry)
    } else if (declaration.type === 'VariableDeclaration') {
      if (!['var', 'let', 'const'].includes(declaration.kind)) {
        unsupported('top-level using declarations have a module-wide lifetime.')
      }

      for (const item of declaration.declarations) {
        if (item.id.type !== 'Identifier') {
          unsupported('use a simple name for each top-level variable instead of destructuring.')
        }

        const entry = binding(item, item.id.name)

        const init = item.init?.type === 'ChainExpression' ? item.init.expression : item.init
        if (init && isFunction(init)) entry.callable = true
        else if (init?.type === 'Identifier') entry.alias = init.name
        else if (init?.type === 'MemberExpression') {
          let base = init.object
          while (base.type === 'MemberExpression' || base.type === 'ChainExpression') {
            base = base.type === 'MemberExpression' ? base.object : base.expression
          }
          if (base.type === 'Identifier') {
            entry.alias = base.name
            entry.member = base === init.object ? staticKey(init.property, init.computed) : null
          }
        }

        if (isNamed) exports.set(item.id.name, entry)
      }
    } else if (
      statement.type !== 'EmptyStatement' &&
      !(statement.type === 'ExpressionStatement' && statement.directive === 'use strict')
    ) {
      unsupported(
        `top-level ${statement.type} cannot be assigned to a route export. Move the work into a function or an imported module.`,
      )
    }
  }

  function localBinding(name: string) {
    return locals.get(name) ?? unsupported(`unknown local export "${name}".`)
  }

  function recordRead(owner: Binding, node: Identifier, parent: ESTree.Node | null) {
    const binding = localBinding(node.name)
    owner.dependencies.add(binding)

    // A plain namespace alias retains the import. Its use sites determine which
    // members it exposes; passing the namespace itself exposes every member.
    if (owner.alias === node.name && owner.member === undefined) return
    const namespace = followAliases(binding, locals)?.imported
    if (namespace?.name !== '*') return

    owner.namespaceReads ??= new Set()
    for (const member of namespaceMembers(node, parent)) {
      owner.namespaceReads.add(externalBinding(namespace.source, member ?? '*').imported)
    }
  }

  collectReads(program, units, recordRead, unsupported)

  const exported = new Map<string, Binding>()
  for (const [name, target] of exports) {
    exported.set(name, typeof target === 'string' ? localBinding(target) : target)
  }

  return { locals, units, exported }
}

function reachable(roots: Iterable<Binding>) {
  const reached = new Set(roots)
  for (const binding of reached) {
    for (const dependency of binding.dependencies) reached.add(dependency)
  }
  return reached
}

/** Retaining a namespace import does not imply reading every one of its exports.
 * A namespace exposed as a view export, however, can be inspected by its consumer.
 */
function importedValues(roots: Binding[], live: Set<Binding>, locals: Map<string, Binding>) {
  const imports = new Set<Imported>()
  for (const binding of live) {
    if (binding.imported && binding.imported.name !== '*') imports.add(binding.imported)
    for (const read of binding.namespaceReads ?? []) imports.add(read)
  }

  for (const root of roots) {
    const imported = followAliases(root, locals)?.imported
    if (imported?.name === '*') imports.add(imported)
  }
  return [...imports]
}

/** Vite has stripped types and lowered JSX at this point. Resolve identifiers in
 * that JavaScript so function parameters, block declarations and property names
 * cannot accidentally retain a loader import with the same spelling.
 */
export function analyzeRoute(program: ESTree.Program, code: string, file: string) {
  function unsupported(reason: string): never {
    throw new Error(`Cannot separate route "${file}": ${reason}`)
  }

  const { locals, units, exported } = collectBindings(program, unsupported)
  const claimed = reachable(exported.values())

  // Unclaimed bindings may initialize module state for their side effects. Keep
  // them in both environments, as with explicit bare side-effect imports.
  const unclaimed = [...locals.values()].filter((entry) => !entry.imported && !claimed.has(entry))
  const sourceOwners = reachable([...exported.values(), ...unclaimed])
  const usedSources = new Set([...sourceOwners].map((entry) => entry.imported?.source))

  for (const entry of locals.values()) {
    // One loader-only import owns its module even if the same import statement
    // also contains unused specifiers. Completely unassigned imports retain their effects.
    if (entry.imported && !usedSources.has(entry.imported.source)) unclaimed.push(entry)
  }

  const serverNames = ['loader', 'params', 'search'] as const
  const serverExports = serverNames.flatMap((name) => {
    const binding = exported.get(name)
    return binding ? [resolveServerExport(name, binding, locals, unsupported)] : []
  })
  const forwards = serverExports.flatMap(({ forward }) => (forward ? [forward] : []))

  const dataExports = new Set<string>(serverExports.map((entry) => entry.exported))
  const viewExports = [...exported.keys()].filter((name) => !dataExports.has(name))
  if (exported.has('select')) dataExports.add('select')

  // The RSC facade uses its callable selector. Other view exports come from the client reference.
  const referenceExports = viewExports.filter((name) => !dataExports.has(name))
  const viewRoots = viewExports.map((name) => exported.get(name)!)
  const viewBindings = reachable([...unclaimed, ...viewRoots])
  const viewImports = forwards.length ? importedValues(viewRoots, viewBindings, locals) : []

  function project(side: Side, resolvedSources?: ReadonlyMap<string, string>) {
    const visible = side === 'view' ? new Set(viewExports) : dataExports
    const live =
      side === 'view' ? viewBindings : reachable([...unclaimed, ...Array.from(visible, (name) => exported.get(name)!)])

    if (side === 'view') {
      const moduleId = (source: string) => resolvedSources?.get(source) ?? source
      for (const { exported, bindings, forward } of serverExports) {
        const readsLocal = [...bindings].some((entry) => live.has(entry))
        const readsForward =
          forward &&
          viewImports.some(
            (read) =>
              (read.name === '*' || read.name === forward.name) && moduleId(read.source) === moduleId(forward.source),
          )
        if (readsLocal || readsForward) {
          unsupported(
            exported === 'loader'
              ? 'a client export or module initializer references the server loader.'
              : `a client export or initializer references the ${exported} schema. Use the parsed module inputs.`,
          )
        }
      }
    }

    const retained = new Set<ESTree.Node>()

    for (const [node, entry] of units) {
      if (live.has(entry)) retained.add(node)
    }

    return emitProjection(program, code, file, retained, visible)
  }

  return {
    viewExports,
    referenceExports,
    forwards,
    viewImports,
    project,
    hasInputSchemas: exported.has('params') || exported.has('search'),
  }
}
