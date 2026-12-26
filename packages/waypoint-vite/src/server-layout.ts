import type { ImportDeclaration, Program, VariableDeclarator } from 'oxc-parser'
import type { Rolldown } from 'vite'

import MagicString from 'magic-string'
import { isReferenceIdentifier, ScopeTracker, walk } from 'oxc-walker'
import { parseSync, transformWithOxc } from 'vite'

import { middlewareSpecifier } from './module-ids'
import { exportName, isFunction } from './route-bindings'
import { isStyleImport, pruneExportList } from './route-projection'

type Part = Program['body'][number] | VariableDeclarator

const viewNames = new Set(['default', 'Pending', 'ErrorBoundary'])

/**
 * A server layout can contain arbitrary setup code, destructuring and re-exports. A single declaration
 * can also initialize both middleware and a view. Treat each declarator independently, keeping its
 * binding pattern and initializer intact.
 */
function layoutParts(code: string, file: string) {
  const { program, module } = parseSync(file, code, { lang: 'js', sourceType: 'module' })
  const parts = new Map<number, Part>()
  const exports = new Map<Part, Map<string, string | null>>()
  const views = new Set<Part>()
  const server = new Set<Part>()
  const exported = new Map(module.staticExports.map(({ start, entries }) => [start, entries]))

  for (const statement of program.body) {
    const entries = exported.get(statement.start)
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
    const group = declaration?.type === 'VariableDeclaration' && declaration.declarations.length > 1

    for (const part of group ? declaration.declarations : [statement]) {
      parts.set(part.start, part)
      if (!entries) continue

      const names = new Map<string, string | null>()
      for (const { exportName, localName } of entries) {
        if (localName.start !== null && (localName.start < part.start || localName.start >= part.end)) continue
        const name = exportName.kind === 'Default' ? 'default' : (exportName.name ?? '*')
        names.set(name, localName.name)
      }
      exports.set(part, names)

      // A local export list can be pruned. Keep other mixed declarations intact in the outer scope.
      const list = statement.type === 'ExportNamedDeclaration' && !statement.declaration && !statement.source
      const exportedNames = [...names.keys()]
      const onlyViews = exportedNames.every((name) => viewNames.has(name))
      if (onlyViews || (list && exportedNames.some((name) => viewNames.has(name)))) views.add(part)
      else server.add(part)
    }
  }

  const needsAwait = isolateViews(program, parts, server, views)
  return { program, parts, exports, views, needsAwait }
}

/** A default export can initialize a value directly. A bare name leaves initialization to its declaration. */
function initializer(part: Part) {
  if (part.type === 'ExportDefaultDeclaration') {
    const value = part.declaration
    return value.type === 'Identifier' ? undefined : value
  }

  const declaration = part.type === 'ExportNamedDeclaration' ? part.declaration : part
  if (declaration?.type === 'VariableDeclaration') return declaration.declarations[0]?.init
  if (declaration?.type === 'VariableDeclarator') return declaration.init
}

/** Keep shared declarations in the outer scope. The inner closure can read or assign them directly. */
function isolateViews(program: Program, parts: Map<number, Part>, server: Set<Part>, views: Set<Part>) {
  const scope = new ScopeTracker({ preserveExitedScopes: true })
  const owners = new Map<number, Part>()
  let part: Part

  walk(program, {
    scopeTracker: scope,
    enter(node) {
      const current = parts.get(node.start)
      if (current) part = current
      owners.set(node.start, part)
    },
  })
  scope.freeze()

  const reads = new Map([...parts.values()].map((item) => [item, new Set<Part>()]))
  const awaited = new Set<Part>()

  walk(program, {
    scopeTracker: scope,
    enter(node, parent) {
      const statement = owners.get(node.start)!
      if (node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await)) awaited.add(statement)

      if (node.type !== 'Identifier' || !isReferenceIdentifier(node, parent)) return
      const declaration = scope.getDeclaration(node.name)
      if (declaration?.scope !== '') return

      const owner = owners.get(declaration.node.start)!

      // One export list can name both the view and the middleware.
      if (parent?.type === 'ExportSpecifier' && !viewNames.has(exportName(parent.exported))) server.add(owner)
      else reads.get(statement)!.add(owner)
    },
  })

  // Follow the view's dependencies first. Everything else, including bare imports and unused initializers,
  // can affect middleware.
  const initialization = new Set<Part>()
  for (const view of views) {
    for (const dependency of reads.get(view)!) views.add(dependency)

    // Creating a function doesn't run its body, but another initializer may call it.
    const value = initializer(view)
    if (value && !isFunction(value)) initialization.add(view)
  }

  for (const item of parts.values()) {
    if (!views.has(item)) server.add(item)
  }

  // An initializer can change a shared value through a local helper, even if only the view reads its result.
  // Link each input back to its caller so the server traversal keeps the whole group if it needs any member.
  for (const item of initialization) {
    for (const dependency of reads.get(item)!) {
      initialization.add(dependency)
      reads.get(dependency)!.add(item)
    }
  }

  for (const item of server) {
    views.delete(item)
    for (const dependency of reads.get(item)!) server.add(dependency)
  }

  return [...awaited].some((item) => views.has(item))
}

/** Give each variable its own declaration when only part of a statement moves into the view. */
function splitDeclarations(program: Program, output: MagicString, views: Set<Part>) {
  for (const statement of program.body) {
    const exported = statement.type === 'ExportNamedDeclaration'
    const declaration = exported ? statement.declaration : statement
    if (declaration?.type !== 'VariableDeclaration' || declaration.declarations.length < 2) continue
    if (!declaration.declarations.some((item) => views.has(item))) continue

    let previous = statement.start
    for (const item of declaration.declarations) {
      const prefix = exported && !views.has(item) ? 'export ' : ''
      output.remove(previous, item.start)
      output.appendRight(item.start, prefix + declaration.kind + ' ')
      output.appendLeft(item.end, ';\n')
      previous = item.end
    }
    if (previous < statement.end) output.remove(previous, statement.end)
  }
}

/**
 * Import the view's dependencies statically in the page entry. Pass their live namespaces into the closure.
 * Oxc resolves local scopes and shorthand properties. Reading a named import with the comma operator also
 * preserves a bare function call's undefined receiver.
 */
function viewImport(statement: ImportDeclaration, namespace: string, define: Record<string, string>) {
  for (const specifier of statement.specifiers) {
    const name = specifier.type === 'ImportSpecifier' ? exportName(specifier.imported) : 'default'
    define[specifier.local.name] =
      specifier.type === 'ImportNamespaceSpecifier' ? namespace : `(0, ${namespace}[${JSON.stringify(name)}])`
  }
}

/**
 * A server layout and its middleware share one lexical scope. For example, the loader and view can both
 * assign to a variable declared beside the middleware. Only the page calls the factory that initializes
 * the views, once at module evaluation. No additional dynamic imports are needed.
 */
export async function serverLayout(code: string, file: string, middleware: boolean): Promise<Rolldown.TransformResult> {
  const { program, parts, exports, views, needsAwait } = layoutParts(code, file)

  let prefix = '__waypoint'
  while (code.includes(prefix)) prefix += '_'

  const source = JSON.stringify(middlewareSpecifier(file))
  const facade = [`export * from ${source};`]
  const imports: string[] = []
  const define: Record<string, string> = Object.create(null)
  const results = new Map<string, string>()

  // Anchor the closure after the last statement, including when the last statement itself moves.
  const output = new MagicString(code + '\n')
  splitDeclarations(program, output, views)

  for (const statement of parts.values()) {
    const { start, end } = statement
    const names = exports.get(statement)
    const style = isStyleImport(statement)

    if (!views.has(statement) && !style) {
      if (names?.has('default')) facade.push(`export { default } from ${source};`)
      continue
    }

    const forwarded =
      statement.type === 'ExportAllDeclaration' || (statement.type === 'ExportNamedDeclaration' && statement.source)
    if (style || forwarded) {
      facade.push(code.slice(start, end))
      output.remove(start, end)
      continue
    }

    if (statement.type === 'ImportDeclaration') {
      const namespace = prefix + imports.length
      imports.push(namespace)
      facade.push(`import * as ${namespace} from ${code.slice(statement.source.start, end)}`)
      viewImport(statement, namespace, define)
      output.remove(start, end)
      continue
    }

    for (const [name, local] of names ?? []) {
      if (viewNames.has(name)) results.set(name, local ?? prefix + 'Default')
    }

    if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      const keep = new Set([...names!.keys()].filter((name) => !viewNames.has(name)))
      pruneExportList(output, statement, keep)
      continue
    }

    if (statement.type === 'ExportDefaultDeclaration' || statement.type === 'ExportNamedDeclaration') {
      const anonymous = statement.type === 'ExportDefaultDeclaration' && !names?.get('default')
      output.overwrite(start, statement.declaration!.start, anonymous ? `const ${prefix}Default = ` : '')
    }
    output.appendLeft(end, '\n')
    output.move(start, end, code.length + 1)
  }

  if (results.size) {
    const args = imports.join(', ')
    const properties = [...results].map(([name, local]) => `${name}: ${local}`)
    output.appendRight(code.length, `\nexport const ${prefix}Views = ${needsAwait ? 'async ' : ''}(${args}) => {\n`)
    output.append(`\nreturn { ${properties.join(', ')} }\n};`)

    facade.push(
      `import { ${prefix}Views } from ${source};`,
      `const views = ${needsAwait ? 'await ' : ''}${prefix}Views(${args});`,
    )
    for (const name of results.keys()) {
      facade.push(
        name === 'default'
          ? 'const Layout = views.default; export default Layout;'
          : `export const ${name} = views.${name};`,
      )
    }
  }

  if (!middleware) return { code: facade.join('\n'), map: { mappings: '' } }

  const map = output.generateMap({ source: file, hires: true })
  if (!imports.length) return { code: output.toString(), map }
  return transformWithOxc(output.toString(), file, { lang: 'js', define, sourcemap: true }, map)
}
