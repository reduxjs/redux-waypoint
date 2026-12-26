import type { SourceMap } from 'magic-string'
import type * as ESTree from 'oxc-parser'

import MagicString from 'magic-string'

import { exportName } from './route-bindings'

export type ProjectedModule = { code: string; map: SourceMap }

export type ProjectionOptions = {
  middlewareOnly?: boolean
  /** Insert a property receiver before writes to shared locals owned by another projection. */
  writes?: { receiver: string; positions: number[] }
}

type Span = { start: number; end: number }

/**
 * Remove unused list items along with the comma after them. For items at the end, remove the preceding comma
 * instead. This leaves the source text of the remaining items intact. The caller handles an entirely empty list.
 */
function pruneList<T extends Span>(output: MagicString, elements: T[], kept: Set<T>) {
  let lastKept: Span | undefined
  let firstOmitted: Span | undefined

  for (const element of elements) {
    if (!kept.has(element)) {
      firstOmitted ??= element
      continue
    }

    if (firstOmitted) output.remove(firstOmitted.start, element.start)
    firstOmitted = undefined
    lastKept = element
  }

  if (firstOmitted && lastKept) output.remove(lastKept.end, elements.at(-1)!.end)
}

/** Drop unused import names. Keep a bare import such as `import './setup'` for its side effects. */
function pruneImport(
  code: string,
  output: MagicString,
  statement: ESTree.ImportDeclaration,
  retainedNodes: Set<ESTree.Node>,
) {
  const kept = statement.specifiers.filter((specifier) => retainedNodes.has(specifier))

  if (kept.length === statement.specifiers.length) return
  if (kept.length === 0) {
    output.remove(statement.start, statement.end)
    return
  }

  // Rebuild the part before `from` so default, namespace, and named imports keep the right punctuation. The
  // module path and import attributes stay as written.
  const clauses: string[] = []
  const namedSpecifiers: string[] = []

  for (const specifier of kept) {
    const text = code.slice(specifier.start, specifier.end)

    if (specifier.type === 'ImportSpecifier') namedSpecifiers.push(text)
    else clauses.push(text)
  }

  if (namedSpecifiers.length) clauses.push(`{ ${namedSpecifiers.join(', ')} }`)
  output.overwrite(statement.start, statement.source.start, `import ${clauses.join(', ')} from `)
}

function pruneExportList(output: MagicString, statement: ESTree.ExportNamedDeclaration, exportedNames: Set<string>) {
  const kept = statement.specifiers.filter((specifier) => exportedNames.has(exportName(specifier.exported)))

  if (kept.length === statement.specifiers.length) return
  if (kept.length === 0) output.remove(statement.start, statement.end)
  else pruneList(output, statement.specifiers, new Set(kept))
}

/**
 * Edit the original source so declarations keep their evaluation order and the source map points back to the
 * route file. Each build keeps the declarations it uses and exports only the requested names.
 */
export function emitProjection(
  program: ESTree.Program,
  code: string,
  file: string,
  retainedNodes: Set<ESTree.Node>,
  exportedNames: Set<string>,
  { middlewareOnly, writes }: ProjectionOptions = {},
): ProjectedModule {
  const output = new MagicString(code)
  const exportedVariables: string[] = []

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      // A bare import (often CSS) belongs to the page. Middleware loads only its own dependencies.
      if (middlewareOnly && !statement.specifiers.length) output.remove(statement.start, statement.end)
      else pruneImport(code, output, statement, retainedNodes)
      continue
    }

    if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      pruneExportList(output, statement, exportedNames)
      continue
    }

    const isDefault = statement.type === 'ExportDefaultDeclaration'
    const isNamed = statement.type === 'ExportNamedDeclaration'
    const declaration = isDefault || isNamed ? statement.declaration! : statement

    if (declaration.type === 'VariableDeclaration') {
      const kept = declaration.declarations.filter((declarator) => retainedNodes.has(declarator))

      if (kept.length === 0) {
        output.remove(statement.start, statement.end)
        continue
      }

      pruneList(output, declaration.declarations, new Set(kept))

      // One `export const` can declare public and private names in the same statement. Keep the variables
      // together and export the public names at the end.
      if (isNamed) {
        output.remove(statement.start, declaration.start)

        for (const { id } of kept) {
          if (id.type === 'Identifier' && exportedNames.has(id.name)) exportedVariables.push(id.name)
        }
      }

      continue
    }

    // If this build still uses the declaration locally, remove only its export prefix. Otherwise remove the
    // entire statement.
    if (isDefault) {
      if (!retainedNodes.has(declaration)) output.remove(statement.start, statement.end)
      else if (!exportedNames.has('default')) output.remove(statement.start, declaration.start)
    } else if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      if (!retainedNodes.has(declaration)) output.remove(statement.start, statement.end)
      else if (isNamed && !exportedNames.has(declaration.id!.name)) output.remove(statement.start, declaration.start)
    }
  }

  if (writes) {
    for (const start of writes.positions) output.prependLeft(start, writes.receiver + '.')
  }

  if (exportedVariables.length) output.append(`\nexport { ${exportedVariables.join(', ')} };\n`)

  return { code: output.toString(), map: output.generateMap({ source: file, hires: true, includeContent: false }) }
}
