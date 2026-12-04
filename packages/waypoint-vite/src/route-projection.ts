import type { SourceMap } from 'magic-string'
import type * as ESTree from 'oxc-parser'

import MagicString from 'magic-string'

import { exportName } from './route-bindings'

/** One side of a split route module, with a source map back to the original file. */
export type ProjectedModule = { code: string; map: SourceMap }

type Span = { start: number; end: number }

/**
 * Remove the omitted elements of a comma-separated list without shifting the surviving source positions.
 * Omitted elements before a kept one go with their trailing commas, and omitted elements after the last kept one
 * go with the comma before them. The caller removes a list that keeps nothing.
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

/**
 * Keep only the retained specifiers of an import, or remove the import when none remain.
 * A bare side-effect import has no specifiers and is always kept.
 */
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

  // Default, namespace, and braced specifiers use different separators, so rewrite the clause list instead of
  // pruning it in place. The source literal and any import attributes after it stay untouched.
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

/** Keep only the specifiers of an `export { ... }` list that this projection exports. */
function pruneExportList(output: MagicString, statement: ESTree.ExportNamedDeclaration, exportedNames: Set<string>) {
  const kept = statement.specifiers.filter((specifier) => exportedNames.has(exportName(specifier.exported)))

  if (kept.length === statement.specifiers.length) return
  if (kept.length === 0) output.remove(statement.start, statement.end)
  else pruneList(output, statement.specifiers, new Set(kept))
}

/**
 * Emit one projection of a route module, keeping the declarations and specifiers in `retainedNodes` and exporting
 * only `exportedNames`. Editing the original spans retains source positions and the module's evaluation order.
 */
export function emitProjection(
  program: ESTree.Program,
  code: string,
  file: string,
  retainedNodes: Set<ESTree.Node>,
  exportedNames: Set<string>,
): ProjectedModule {
  const output = new MagicString(code)
  const exportedVariables: string[] = []

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      pruneImport(code, output, statement, retainedNodes)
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

      // One `export const` list can mix names this projection exports with names it only uses internally.
      // Drop the `export` keyword and re-export just the exported names at the end of the module.
      if (isNamed) {
        output.remove(statement.start, declaration.start)

        for (const { id } of kept) {
          if (id.type === 'Identifier' && exportedNames.has(id.name)) exportedVariables.push(id.name)
        }
      }

      continue
    }

    // A declaration that is not retained goes with its whole statement. A retained declaration that this
    // projection does not export keeps its code but loses its `export` or `export default` prefix.
    if (isDefault) {
      if (!retainedNodes.has(declaration)) output.remove(statement.start, statement.end)
      else if (!exportedNames.has('default')) output.remove(statement.start, declaration.start)
    } else if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
      if (!retainedNodes.has(declaration)) output.remove(statement.start, statement.end)
      else if (isNamed && !exportedNames.has(declaration.id!.name)) output.remove(statement.start, declaration.start)
    }
  }

  if (exportedVariables.length) output.append(`\nexport { ${exportedVariables.join(', ')} };\n`)

  return { code: output.toString(), map: output.generateMap({ source: file, hires: true, includeContent: false }) }
}
