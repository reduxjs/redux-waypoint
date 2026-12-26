import type * as ESTree from 'oxc-parser'
import type { ScopeTrackerNode } from 'oxc-walker'

import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'

/** An import source and the name it exports. `*` means the whole namespace. */
export type Imported = { source: string; name: string }

/**
 * A top-level name or anonymous default export that the splitter can keep or drop. Imports and re-exports of the
 * same value use the same binding.
 */
export type Binding = {
  start: number

  /** Other top-level names this declaration uses and the source offsets of their references. */
  dependencies: Map<Binding, number>

  /** Direct assignments and updates, including those inside functions that run after module initialization. */
  writes?: { writer: Binding; start: number }[]

  /**
   * The original name in an assignment like `const value = other`, `const value = other.key`, or
   * `export default other`.
   */
  alias?: string

  /**
   * For `other.key`, this is `key`. A plain alias has no member. `null` means a nested or computed access whose
   * value we can't identify here.
   */
  member?: string | null

  /** True for a function declaration or a variable initialized with a function. */
  callable?: boolean

  imported?: Imported

  /** References to namespace members and their source offsets. `*` means it could use any export. */
  namespaceReads?: Map<Imported, number>
}

/** Report the source position that prevents a route module or managed component from being split. */
export type Unsupported = (reason: string, start: number) => never

/** Look up a route's bindings by local name, declaration node, or export name. */
export type RouteBindings = {
  locals: Map<string, Binding>

  /**
   * Find a binding by the syntax node that introduced it. The splitter uses these nodes to decide which parts of
   * the original source to keep.
   */
  bindingsByNode: Map<ESTree.Node, Binding>

  exportBindings: Map<string, Binding>
  exportPositions: Map<string, number>
}

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>
type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression
type TopLevelStatement = ESTree.Program['body'][number]

/** An export can come before its declaration. Save the local name until we've collected all the bindings. */
type ExportTarget = Binding | string

function isFunction(node: ESTree.Node): node is FunctionNode {
  return (
    node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'
  )
}

/** Import and export names can be identifiers or quoted strings. */
export function exportName(name: ESTree.ModuleExportName) {
  return name.type === 'Identifier' ? name.name : name.value
}

/** Use `default` for a default import and `*` for a namespace import. */
function importedName(specifier: ESTree.ImportDeclarationSpecifier) {
  if (specifier.type === 'ImportSpecifier') return exportName(specifier.imported)

  return specifier.type === 'ImportDefaultSpecifier' ? 'default' : '*'
}

/** Read keys like `obj.name` and `obj['name']`. A computed name such as `obj[key]` is unknown here. */
function staticKey(key: ESTree.Node, computed: boolean) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return null
}

/** Find the base of a chain, for example `a` in `a.b?.c`. */
function memberRoot(expression: ESTree.MemberExpression) {
  let object = expression.object

  while (object.type === 'MemberExpression' || object.type === 'ChainExpression') {
    object = object.type === 'MemberExpression' ? object.object : object.expression
  }

  return object
}

/** In `const { a } = value` and `({ a } = value)`, the assignment target tells us which fields the code reads. */
function assignmentTarget(value: Identifier, parent: ESTree.Node | null) {
  if (parent?.type === 'VariableDeclarator' && parent.init === value) return parent.id
  if (parent?.type === 'AssignmentExpression' && parent.right === value) return parent.left
  return undefined
}

/**
 * List the namespace members this expression could read. A property access or destructuring can name specific
 * exports. An unknown key, a rest pattern, or a reference to the whole namespace can expose any export. Mark
 * those with `null`.
 */
function namespaceMembers(namespace: Identifier, parent: ESTree.Node | null) {
  if (parent?.type === 'MemberExpression' && parent.object === namespace) {
    return [staticKey(parent.property, parent.computed)]
  }

  const target = assignmentTarget(namespace, parent)

  if (target?.type === 'ObjectPattern') {
    return target.properties.map((property) =>
      property.type === 'Property' ? staticKey(property.key, property.computed) : null,
    )
  }

  return [null]
}

/** Follow `const a = b` or `export default b`. A property access needs a separate check. */
function plainAliasOf(binding: Binding) {
  return binding.member === undefined ? binding.alias : undefined
}

/**
 * Follow aliases back to the original binding and add each one to `visited`. A missing name or a cycle returns
 * `undefined`. Constructors and arguments can be shared with the view even when the resulting value is
 * server-only.
 */
export function followAliases(
  binding: Binding | undefined,
  locals: Map<string, Binding>,
  visited = new Set<Binding>(),
) {
  while (binding && !visited.has(binding)) {
    visited.add(binding)

    const aliased = plainAliasOf(binding)
    if (!aliased) return binding

    binding = locals.get(aliased)
  }
}

function isMutation(node: ESTree.Node) {
  return (
    node.type === 'AssignmentExpression' ||
    node.type === 'UpdateExpression' ||
    (node.type === 'UnaryExpression' && node.operator === 'delete')
  )
}

/** A direct call to `eval` can use names that never appear elsewhere in the source. */
function isDirectEval(node: ESTree.Node) {
  return node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'eval'
}

/**
 * A default parameter can read an outer variable with the same name as a `var` inside the function. The scope
 * tracker sees the body declaration here. Detect that case before the splitter drops the outer binding.
 */
function isParameterReadOfBodyVar(
  reference: Identifier,
  declaration: ScopeTrackerNode | null,
  enclosingFunctions: FunctionNode[],
) {
  if (declaration?.type !== 'Variable' || declaration.variableNode.kind !== 'var') return false

  const declared = declaration.node

  return enclosingFunctions.some(
    ({ body }) => body && reference.start < body.start && declared.start >= body.start && declared.end <= body.end,
  )
}

/**
 * Find the top-level bindings each declaration uses. Resolve names in their JS scopes so a later declaration is
 * visible and a shadowing local stays local. Reject direct eval, top-level mutations, and parameter defaults the
 * scope tracker can't resolve reliably.
 */
function collectReads(
  program: ESTree.Program,
  bindingsByNode: Map<ESTree.Node, Binding>,
  recordRead: (reader: Binding, reference: Identifier, parent: ESTree.Node | null) => void,
  unsupported: Unsupported,
) {
  // Collect scopes first so the second walk can resolve names declared later in the file.
  const scope = new ScopeTracker({ preserveExitedScopes: true })

  walk(program, { scopeTracker: scope })
  scope.freeze()

  // Track which declaration we're inside and whether the current expression is inside a function.
  let reader: Binding | undefined
  const enclosingFunctions: FunctionNode[] = []

  walk(program, {
    scopeTracker: scope,

    enter(node, parent) {
      reader = bindingsByNode.get(node) ?? reader
      if (isFunction(node)) enclosingFunctions.push(node)

      if (enclosingFunctions.length === 0 && isMutation(node)) {
        unsupported(
          'a top-level mutation could affect another export. Move it into a function or an imported module.',
          node.start,
        )
      }

      if (isDirectEval(node)) {
        unsupported('direct eval can read variables by name. Replace it with explicit references.', node.start)
      }

      if (!reader || node.type !== 'Identifier' || !isReferenceIdentifier(node, parent)) return

      const declaration = scope.getDeclaration(node.name)

      if (isParameterReadOfBodyVar(node, declaration, enclosingFunctions)) {
        unsupported(
          `parameter initializer "${node.name}" conflicts with a function-body var of the same name. Rename the variable inside the function.`,
          node.start,
        )
      }

      // ScopeTracker uses the empty string for module scope.
      if (declaration?.scope === '') recordRead(reader, node, parent)
    },

    leave(node) {
      if (isFunction(node)) enclosingFunctions.pop()
      if (bindingsByNode.has(node)) reader = undefined
    },
  })
}

/** Empty statements and the `use strict` directive don't introduce bindings. */
function isInertStatement(statement: TopLevelStatement) {
  return (
    statement.type === 'EmptyStatement' ||
    (statement.type === 'ExpressionStatement' && statement.directive === 'use strict')
  )
}

/**
 * Collect declarations before resolving references and local exports. Both can use names declared later in the
 * module.
 */
export function collectBindings(program: ESTree.Program, unsupported: Unsupported): RouteBindings {
  const locals = new Map<string, Binding>()
  const bindingsByNode = new Map<ESTree.Node, Binding>()
  const exportTargets = new Map<string, ExportTarget>()
  const exportPositions = new Map<string, number>()
  const importedBindings = new Map<string, Binding & { imported: Imported }>()

  function recordExport(name: string, target: ExportTarget, start: number) {
    exportTargets.set(name, target)
    exportPositions.set(name, start)
  }

  /** Each top-level name must identify a single binding. */
  function declareLocal(name: string, binding: Binding, start: number) {
    if (locals.has(name))
      unsupported(`multiple top-level declarations of "${name}". Give each one a distinct name.`, start)
    locals.set(name, binding)
  }

  /** Associate a declaration node with its binding. An anonymous default export has no local name. */
  function declareNode(node: ESTree.Node, name?: string) {
    const binding: Binding = { start: node.start, dependencies: new Map() }

    if (name) declareLocal(name, binding, node.start)
    bindingsByNode.set(node, binding)

    return binding
  }

  /**
   * Reuse the same binding when several imports or re-exports refer to one export. We can then compare their
   * `imported` objects by identity.
   */
  function importedBinding(source: string, name: string, start: number) {
    const key = JSON.stringify([source, name])
    let binding = importedBindings.get(key)

    if (!binding) {
      binding = { start, dependencies: new Map(), imported: { source, name } }
      importedBindings.set(key, binding)
    }

    return binding
  }

  function localBinding(name: string, start: number) {
    return (
      locals.get(name) ??
      unsupported(`unknown local export "${name}". Declare or import it before exporting it.`, start)
    )
  }

  function collectImport(statement: ESTree.ImportDeclaration) {
    for (const specifier of statement.specifiers) {
      const binding = importedBinding(statement.source.value, importedName(specifier), specifier.start)

      declareLocal(specifier.local.name, binding, specifier.local.start)
      bindingsByNode.set(specifier, binding)
    }
  }

  function collectExportList(statement: ESTree.ExportNamedDeclaration) {
    for (const specifier of statement.specifiers) {
      const local = exportName(specifier.local)
      const target = statement.source ? importedBinding(statement.source.value, local, specifier.start) : local

      recordExport(exportName(specifier.exported), target, specifier.exported.start)
    }
  }

  /** Record each variable separately, even when a single declaration defines several names. */
  function collectVariables(declaration: ESTree.VariableDeclaration, isExported: boolean) {
    if (!['var', 'let', 'const'].includes(declaration.kind)) {
      unsupported(
        'top-level using declarations have a module-wide lifetime. Move resource management into the function that uses it.',
        declaration.start,
      )
    }

    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== 'Identifier') {
        unsupported('use a simple name for each top-level variable instead of destructuring.', declarator.id.start)
      }

      const binding = declareNode(declarator, declarator.id.name)
      const init = declarator.init?.type === 'ChainExpression' ? declarator.init.expression : declarator.init

      if (init && isFunction(init)) {
        binding.callable = true
      } else if (init?.type === 'Identifier') {
        binding.alias = init.name
      } else if (init?.type === 'MemberExpression') {
        const root = memberRoot(init)

        if (root.type === 'Identifier') {
          binding.alias = root.name
          // We can identify `root.key` here. For `root.nested.key`, the value of `nested` is still unknown.
          binding.member = root === init.object ? staticKey(init.property, init.computed) : null
        }
      }

      if (isExported) recordExport(declarator.id.name, binding, declarator.id.start)
    }
  }

  /**
   * Register the declarations the splitter understands and reject other top-level statements that could change
   * how the module runs.
   */
  function collectDeclaration(statement: TopLevelStatement) {
    const isDefault = statement.type === 'ExportDefaultDeclaration'
    const isNamed = statement.type === 'ExportNamedDeclaration'
    const declaration = isDefault || isNamed ? statement.declaration! : statement

    if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      const name = declaration.id?.name
      const binding = declareNode(declaration, name)

      binding.callable = declaration.type === 'FunctionDeclaration'

      if (isDefault) recordExport('default', binding, declaration.start)
      else if (isNamed && name) recordExport(name, binding, declaration.start)
    } else if (isDefault) {
      // An anonymous default expression still needs a binding so we can keep or remove it.
      const binding = declareNode(declaration)

      if (declaration.type === 'Identifier') binding.alias = declaration.name

      recordExport('default', binding, declaration.start)
    } else if (declaration.type === 'VariableDeclaration') {
      collectVariables(declaration, isNamed)
    } else if (!isInertStatement(statement)) {
      unsupported(
        'this statement runs at module scope. Move the work into a function or an imported module so it runs on the intended side.',
        statement.start,
      )
    }
  }

  /** Record the dependency and, for a namespace import, which exports this reference could use. */
  function recordRead(reader: Binding, reference: Identifier, parent: ESTree.Node | null) {
    const binding = localBinding(reference.name, reference.start)
    reader.dependencies.set(binding, reference.start)

    if (parent?.type === 'UpdateExpression' || (parent?.type === 'AssignmentExpression' && parent.left === reference)) {
      binding.writes ??= []
      binding.writes.push({ writer: reader, start: reference.start })
    }

    // For `const alias = namespace`, wait until something uses `alias` to see which members it reads. Passing
    // the whole namespace to another function makes every export accessible.
    if (plainAliasOf(reader) === reference.name) return

    const namespace = followAliases(binding, locals)?.imported
    if (namespace?.name !== '*') return

    reader.namespaceReads ??= new Map()
    for (const member of namespaceMembers(reference, parent)) {
      reader.namespaceReads.set(
        importedBinding(namespace.source, member ?? '*', reference.start).imported,
        reference.start,
      )
    }
  }

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      collectImport(statement)
    } else if (statement.type === 'ExportAllDeclaration') {
      unsupported('use explicit named re-exports in place of export *.', statement.start)
    } else if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      collectExportList(statement)
    } else {
      collectDeclaration(statement)
    }
  }

  collectReads(program, bindingsByNode, recordRead, unsupported)

  const exportBindings = new Map<string, Binding>()
  for (const [name, target] of exportTargets) {
    exportBindings.set(name, typeof target === 'string' ? localBinding(target, exportPositions.get(name)!) : target)
  }

  return { locals, bindingsByNode, exportBindings, exportPositions }
}
