import type * as ESTree from 'oxc-parser'
import type { ScopeTrackerNode } from 'oxc-walker'

import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'

/**
 * An export of another module, identified by its import source and exported name.
 * The name `*` stands for the whole namespace object.
 */
export type Imported = { source: string; name: string }

/**
 * A node in a route module's dependency graph: a top-level declaration, an import, or an anonymous default export.
 * Every import and re-export of the same module export shares one binding.
 */
export type Binding = {
  /** The top-level bindings read anywhere in this declaration, including inside its functions. */
  dependencies: Set<Binding>

  /**
   * The name this value is read from, as in `const value = other`, `const value = other.key`, or
   * `export default other`.
   */
  alias?: string

  /**
   * The member read from `alias`: undefined for the value itself, a static key as in `other.key`, or null for a
   * computed or nested member such as `other[key]` or `other.a.b`.
   */
  member?: string | null

  /** Declared as a function, or initialized with a function expression. */
  callable?: boolean

  /** The other module's export behind an import or re-export. */
  imported?: Imported

  /** The namespace import members this declaration may read. The name `*` means it may read any of them. */
  namespaceReads?: Set<Imported>
}

/** Throws the "Cannot separate route" error for the route being analyzed, explaining why with `reason`. */
export type Unsupported = (reason: string) => never

/** The top-level bindings of a route module, and the export names and source nodes that map onto them. */
export type RouteBindings = {
  /** Every top-level name the module declares or imports. */
  locals: Map<string, Binding>

  /**
   * The node that declares each binding: an import specifier, variable declarator, function or class declaration,
   * or default export expression. A projection keeps exactly the nodes of the bindings it retains.
   */
  bindingsByNode: Map<ESTree.Node, Binding>

  /** The binding behind each export name, including re-exports from other modules. */
  exportBindings: Map<string, Binding>
}

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>
type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression
type TopLevelStatement = ESTree.Program['body'][number]

/**
 * An export names its binding directly, or names a local that is looked up once every declaration is known,
 * since `export { name }` may precede the declaration of `name`.
 */
type ExportTarget = Binding | string

/** Whether a node is a function declaration, function expression, or arrow function. */
function isFunction(node: ESTree.Node): node is FunctionNode {
  return (
    node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'
  )
}

/** The name an import or export specifier refers to, whether written as an identifier or a string literal. */
export function exportName(name: ESTree.ModuleExportName) {
  return name.type === 'Identifier' ? name.name : name.value
}

/** The other module's export that an import specifier binds: a named export, `default`, or the `*` namespace. */
function importedName(specifier: ESTree.ImportDeclarationSpecifier) {
  if (specifier.type === 'ImportSpecifier') return exportName(specifier.imported)

  return specifier.type === 'ImportDefaultSpecifier' ? 'default' : '*'
}

/** The name of an identifier or string literal property key, or null for any other key. */
function staticKey(key: ESTree.Node, computed: boolean) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return null
}

/** The innermost object of a member chain, such as `a` in `a.b?.c`. */
function memberRoot(expression: ESTree.MemberExpression) {
  let object = expression.object

  while (object.type === 'MemberExpression' || object.type === 'ChainExpression') {
    object = object.type === 'MemberExpression' ? object.object : object.expression
  }

  return object
}

/** The pattern a value is assigned to, as in `const { a } = value` or `({ a } = value)`. */
function assignmentTarget(value: Identifier, parent: ESTree.Node | null) {
  if (parent?.type === 'VariableDeclarator' && parent.init === value) return parent.id
  if (parent?.type === 'AssignmentExpression' && parent.right === value) return parent.left
  return undefined
}

/**
 * The members that one read of a namespace import can reach. A static member access or destructuring names them.
 * Null stands for an unknown key, a rest pattern, or the namespace escaping as a whole, any of which can expose
 * every export.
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

/** The name a plain alias such as `const value = other` or `export default other` refers to. */
function plainAliasOf(binding: Binding) {
  return binding.member === undefined ? binding.alias : undefined
}

/**
 * Follow plain aliases to the binding that holds the value itself, adding every binding on the way, including that
 * one, to `visited`. Returns undefined for an alias cycle or a name the module does not declare.
 *
 * Only the value's identity is followed. Its constructor, arguments, and other dependencies can legitimately be
 * shared with the view.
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

/** Whether a node is an assignment, an increment or decrement, or a `delete`. */
function isMutation(node: ESTree.Node) {
  return (
    node.type === 'AssignmentExpression' ||
    node.type === 'UpdateExpression' ||
    (node.type === 'UnaryExpression' && node.operator === 'delete')
  )
}

/** Whether a node is a direct `eval(...)` call, which can read any binding in scope. */
function isDirectEval(node: ESTree.Node) {
  return node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'eval'
}

/**
 * Whether a reference in a function's parameter list resolved to a `var` declared in the body of that function.
 * Parameter initializers cannot see body vars, but the scope tracker hoists them into the function scope, so the
 * reference actually reads an outer binding that the split would otherwise drop.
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
 * Record each top-level binding that a declaration reads. References resolve against a complete scope tree, so a
 * read can refer to a declaration later in the file, and a local that shadows a top-level name is not mistaken for
 * it. Also rejects code the split cannot follow: top-level mutations, direct eval, and parameter initializers whose
 * reads a body var hides.
 */
function collectReads(
  program: ESTree.Program,
  bindingsByNode: Map<ESTree.Node, Binding>,
  recordRead: (reader: Binding, reference: Identifier, parent: ESTree.Node | null) => void,
  unsupported: Unsupported,
) {
  // The first walk builds the complete scope tree that the second walk resolves references against.
  const scope = new ScopeTracker({ preserveExitedScopes: true })

  walk(program, { scopeTracker: scope })
  scope.freeze()

  // The top-level binding whose declaration contains the current node, and the functions around that node.
  let reader: Binding | undefined
  const enclosingFunctions: FunctionNode[] = []

  walk(program, {
    scopeTracker: scope,

    /** Record each top-level binding a declaration reads, and reject code the split cannot follow. */
    enter(node, parent) {
      reader = bindingsByNode.get(node) ?? reader
      if (isFunction(node)) enclosingFunctions.push(node)

      if (enclosingFunctions.length === 0 && isMutation(node)) {
        unsupported('a top-level mutation could affect another export. Move it into a function or an imported module.')
      }

      if (isDirectEval(node)) {
        unsupported('direct eval can read bindings that the route split cannot identify.')
      }

      if (!reader || node.type !== 'Identifier' || !isReferenceIdentifier(node, parent)) return

      const declaration = scope.getDeclaration(node.name)

      if (isParameterReadOfBodyVar(node, declaration, enclosingFunctions)) {
        unsupported(`parameter initializer "${node.name}" conflicts with a function-body var of the same name.`)
      }

      // The module scope is the one with an empty key.
      if (declaration?.scope === '') recordRead(reader, node, parent)
    },

    /** Stop tracking a function or declaration once the walk leaves it. */
    leave(node) {
      if (isFunction(node)) enclosingFunctions.pop()
      if (bindingsByNode.has(node)) reader = undefined
    },
  })
}

/** An empty statement or a `'use strict'` directive, which needs no binding. */
function isInertStatement(statement: TopLevelStatement) {
  return (
    statement.type === 'EmptyStatement' ||
    (statement.type === 'ExpressionStatement' && statement.directive === 'use strict')
  )
}

/**
 * Collect the module's top-level bindings and the reads between them. Every declaration is collected before reads
 * and local re-exports are linked, since either may refer to a binding declared later in the file.
 */
export function collectBindings(program: ESTree.Program, unsupported: Unsupported): RouteBindings {
  const locals = new Map<string, Binding>()
  const bindingsByNode = new Map<ESTree.Node, Binding>()
  const exportTargets = new Map<string, ExportTarget>()
  const importedBindings = new Map<string, Binding & { imported: Imported }>()

  /** Register a top-level name, rejecting a second declaration of the same name. */
  function declareLocal(name: string, binding: Binding) {
    if (locals.has(name)) unsupported(`multiple top-level declarations of "${name}".`)
    locals.set(name, binding)
  }

  /** Create the binding a top-level node declares, under its local name if it has one. */
  function declareNode(node: ESTree.Node, name?: string) {
    const binding: Binding = { dependencies: new Set() }

    if (name) declareLocal(name, binding)
    bindingsByNode.set(node, binding)

    return binding
  }

  /**
   * The one binding shared by every import and re-export of another module's export. Its `imported` record also
   * serves as the identity of that export, so sets of imports deduplicate by reference.
   */
  function importedBinding(source: string, name: string) {
    const key = JSON.stringify([source, name])
    let binding = importedBindings.get(key)

    if (!binding) {
      binding = { dependencies: new Set(), imported: { source, name } }
      importedBindings.set(key, binding)
    }

    return binding
  }

  /** The binding of a top-level name, rejecting a name the module does not declare or import. */
  function localBinding(name: string) {
    return locals.get(name) ?? unsupported(`unknown local export "${name}".`)
  }

  /** Declare each import specifier as a local bound to the shared binding of the other module's export. */
  function collectImport(statement: ESTree.ImportDeclaration) {
    for (const specifier of statement.specifiers) {
      const binding = importedBinding(statement.source.value, importedName(specifier))

      declareLocal(specifier.local.name, binding)
      bindingsByNode.set(specifier, binding)
    }
  }

  /** Record the target of each name in an `export { ... }` list, whether a local or a re-export. */
  function collectExportList(statement: ESTree.ExportNamedDeclaration) {
    for (const specifier of statement.specifiers) {
      const local = exportName(specifier.local)
      const target = statement.source ? importedBinding(statement.source.value, local) : local

      exportTargets.set(exportName(specifier.exported), target)
    }
  }

  /** Declare a binding for each top-level variable, noting function initializers, aliases, and exports. */
  function collectVariables(declaration: ESTree.VariableDeclaration, isExported: boolean) {
    if (!['var', 'let', 'const'].includes(declaration.kind)) {
      unsupported('top-level using declarations have a module-wide lifetime.')
    }

    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== 'Identifier') {
        unsupported('use a simple name for each top-level variable instead of destructuring.')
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
          // Only a member read directly from the root has a known key: `root.key`, but not `root.nested.key`.
          binding.member = root === init.object ? staticKey(init.property, init.computed) : null
        }
      }

      if (isExported) exportTargets.set(declarator.id.name, binding)
    }
  }

  /** Declare the bindings of a top-level declaration or default export, rejecting other non-inert statements. */
  function collectDeclaration(statement: TopLevelStatement) {
    const isDefault = statement.type === 'ExportDefaultDeclaration'
    const isNamed = statement.type === 'ExportNamedDeclaration'
    const declaration = isDefault || isNamed ? statement.declaration! : statement

    if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      const name = declaration.id?.name
      const binding = declareNode(declaration, name)

      binding.callable = declaration.type === 'FunctionDeclaration'

      if (isDefault) exportTargets.set('default', binding)
      else if (isNamed && name) exportTargets.set(name, binding)
    } else if (isDefault) {
      // `export default <expression>` declares no local name.
      const binding = declareNode(declaration)

      if (declaration.type === 'Identifier') binding.alias = declaration.name

      exportTargets.set('default', binding)
    } else if (declaration.type === 'VariableDeclaration') {
      collectVariables(declaration, isNamed)
    } else if (!isInertStatement(statement)) {
      unsupported(
        `top-level ${statement.type} cannot be assigned to a route export. Move the work into a function or an imported module.`,
      )
    }
  }

  /** Record a declaration's read of a top-level binding, including any namespace members it can reach. */
  function recordRead(reader: Binding, reference: Identifier, parent: ESTree.Node | null) {
    const binding = localBinding(reference.name)
    reader.dependencies.add(binding)

    // `const alias = namespace` reads no member by itself: reads through the alias are recorded where it is used.
    // Any other read records the namespace members it can reach, and passing the namespace on exposes all of them.
    if (plainAliasOf(reader) === reference.name) return

    const namespace = followAliases(binding, locals)?.imported
    if (namespace?.name !== '*') return

    reader.namespaceReads ??= new Set()
    for (const member of namespaceMembers(reference, parent)) {
      reader.namespaceReads.add(importedBinding(namespace.source, member ?? '*').imported)
    }
  }

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      collectImport(statement)
    } else if (statement.type === 'ExportAllDeclaration') {
      unsupported('use explicit named re-exports in place of export *.')
    } else if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      collectExportList(statement)
    } else {
      collectDeclaration(statement)
    }
  }

  collectReads(program, bindingsByNode, recordRead, unsupported)

  const exportBindings = new Map<string, Binding>()
  for (const [name, target] of exportTargets) {
    exportBindings.set(name, typeof target === 'string' ? localBinding(target) : target)
  }

  return { locals, bindingsByNode, exportBindings }
}
