import type { Expression } from 'oxc-parser'

import { readFileSync } from 'node:fs'
import { parseSync } from 'vite'

import { moduleDiagnostic } from './diagnostics'
import { isApiFile } from './module-filenames'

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
  const runtime = new Map<string, number>()
  for (const { exportName, isType, start } of exports) {
    if (isType) continue

    const name = exportName.kind === 'Default' ? 'default' : (exportName.name ?? '*')
    runtime.set(name, exportName.start ?? start)
  }

  return { parsed, exports, runtime, invalid }
}

/** Keep type-only exports separate so they cannot opt an ordinary React component into the managed runtime. */
export function inspectComponent(file: string) {
  const { exports, parsed, runtime } = inspectSource(file, 'managed component candidate')
  const hasInputs = exports.some(({ isType, exportName }) => isType && exportName.name === 'Inputs')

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

const pageExports = new Set(['default', 'actions', 'select', 'Pending', 'ErrorBoundary'])

/**
 * Only explicit manifests can opt in by exporting a loader without a view. In a routes directory a missing
 * default must still fail as a broken page, never publish its data as JSON.
 */
export function inspectRoute(file: string, explicit: boolean, mounts: readonly { file: string }[] = []) {
  const source = inspectSource(file, 'route module')
  const { runtime } = source
  const marked = isApiFile(file) || mounts.some((node) => isApiFile(node.file))

  if (marked || (explicit && runtime.has('loader') && !runtime.has('default'))) {
    for (const [name, position] of runtime) {
      if (pageExports.has(name) || name === '*') {
        source.invalid(`An API route cannot export ${name}. Export a loader and optional middleware.`, position)
      }
    }
    if (!runtime.has('loader')) source.invalid('An API route must export a loader function.', 0)

    return { kind: 'api' } as const
  }

  // A wildcard can forward middleware. An ancestor's middleware must never be silently skipped.
  const middleware = runtime.has('middleware') || runtime.has('*')
  return { kind: 'route', routeId: readRouteId(source), middleware } as const
}

/** A named route must be identifiable from this file alone, including for server-only routes. */
function readRouteId({ parsed, exports, invalid }: ReturnType<typeof inspectSource>) {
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
