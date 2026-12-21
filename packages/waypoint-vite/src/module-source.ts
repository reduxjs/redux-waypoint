import type { Expression } from 'oxc-parser'

import { readFileSync } from 'node:fs'
import { parseSync } from 'vite'

import { moduleDiagnostic } from './diagnostics'

/** Inspect authored exports before Vite erases types, without importing the module or its dependencies. */
function inspectSource(file: string, kind: 'route module' | 'managed component candidate') {
  const code = readFileSync(file, 'utf8')
  const parsed = parseSync(file, code, { preserveParens: false })

  function invalid(reason: string, start: number): never {
    const message = `Cannot inspect ${kind} "${file}": ${reason}`
    const { loc, frame } = moduleDiagnostic(message, file, code, start)

    throw Object.assign(new Error(`${message}\n${file}:${loc.line}:${loc.column + 1}\n${frame}`), { loc, frame })
  }

  const error = parsed.errors[0]
  if (error) invalid(error.message, error.labels[0]?.start ?? 0)

  const exports = parsed.module.staticExports.flatMap((statement) => statement.entries)
  return { parsed, exports, invalid }
}

/** Keep type-only exports separate so they cannot opt an ordinary React component into the managed runtime. */
export function inspectComponent(file: string) {
  const { exports, parsed } = inspectSource(file, 'managed component candidate')
  const runtime = new Set<string>()
  let hasInputs = false

  for (const { exportName, isType } of exports) {
    if (isType) {
      if (exportName.name === 'Inputs') hasInputs = true
    } else if (exportName.kind === 'Default') {
      runtime.add('default')
    } else if (exportName.name) {
      runtime.add(exportName.name)
    }
  }

  // An export list does not shadow the fallback in the augmentation, even when
  // the component defines the type locally and then exports it by name.
  const declaresInputs =
    hasInputs &&
    parsed.program.body.some((statement) => {
      if (statement.type !== 'ExportNamedDeclaration') return false
      const { declaration } = statement
      return (
        (declaration?.type === 'TSInterfaceDeclaration' || declaration?.type === 'TSTypeAliasDeclaration') &&
        declaration.id.name === 'Inputs'
      )
    })

  return { runtime, hasInputs, reexportsInputs: hasInputs && !declaresInputs }
}

/** TypeScript assertions and satisfies checks leave a literal's runtime value unchanged. */
function stringLiteral(value: Expression | null) {
  while (
    value?.type === 'TSAsExpression' ||
    value?.type === 'TSSatisfiesExpression' ||
    value?.type === 'TSTypeAssertion'
  ) {
    value = value.expression
  }

  if (value?.type === 'Literal' && typeof value.value === 'string') return value.value
  if (value?.type === 'TemplateLiteral' && !value.expressions.length) return value.quasis[0]?.value.cooked
}

/** A named route must be identifiable from this file alone, including for server-only routes. */
export function readRouteId(file: string) {
  const { parsed, exports, invalid } = inspectSource(file, 'route module')
  const ids = exports.filter((entry) => !entry.isType && entry.exportName.name === 'routeId')
  const [exported, duplicate] = ids

  if (!exported) return
  if (duplicate) invalid('Declare routeId only once.', duplicate.start)

  for (const statement of parsed.program.body) {
    if (statement.type !== 'ExportNamedDeclaration') continue

    const declaration = statement.declaration
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue

    for (const { id, init } of declaration.declarations) {
      if (id.type !== 'Identifier' || id.name !== 'routeId') continue

      const value = stringLiteral(init)
      if (value?.trim() && !value.trimStart().startsWith('/')) return value
    }
  }

  return invalid(
    "Expected a nonempty string literal that does not start with '/'. Declare export const routeId = 'todos' in this module.",
    exported.start,
  )
}
