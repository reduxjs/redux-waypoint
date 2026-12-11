import type { Argument } from 'oxc-parser'

import assert from 'node:assert/strict'
import { isBuiltin } from 'node:module'
import { parseSync, Visitor } from 'oxc-parser'

/** Inspect emitted imports, including CommonJS dependencies that Rolldown loads through its __require shim. */
export function serverBuiltins(file: string, code: string) {
  const { program, errors } = parseSync(file, code)
  assert.equal(errors.length, 0, `Could not inspect ${file}. ${errors[0]?.message}`)

  const imports = new Set<string>()

  function inspect(source: Argument | null | undefined) {
    let specifier: unknown
    if (source?.type === 'Literal') {
      specifier = source.value
    } else if (source?.type === 'TemplateLiteral' && !source.expressions.length) {
      specifier = source.quasis[0]!.value.cooked
    }

    if (typeof specifier === 'string' && (specifier.startsWith('node:') || isBuiltin(specifier))) {
      imports.add(specifier)
    }
  }

  new Visitor({
    ImportDeclaration({ source }) {
      inspect(source)
    },
    ExportNamedDeclaration({ source }) {
      inspect(source)
    },
    ExportAllDeclaration({ source }) {
      inspect(source)
    },
    ImportExpression({ source }) {
      inspect(source)
    },
    CallExpression({ callee, arguments: args }) {
      if (callee.type === 'Identifier' && (callee.name === 'require' || callee.name === '__require')) {
        inspect(args[0])
      }
    },
  }).visit(program)

  return imports
}
