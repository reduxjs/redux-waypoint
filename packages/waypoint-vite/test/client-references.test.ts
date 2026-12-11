import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync, Visitor } from 'oxc-parser'
import { normalizePath } from 'vite'
import { expect, test } from 'vitest'

import { navigationBoundaries } from '../src/client-references'

function isReact(source: unknown) {
  return typeof source === 'string' && (source === 'react' || source.startsWith('react/'))
}

/** Inspect module dependencies in source, before a build can drop an unregistered module. */
function importsReact(file: string, source: string) {
  const { program, module, errors } = parseSync(file, source)
  expect(errors, file).toEqual([])

  // A re-export also loads its source unless it only exports types.
  const reexportsReact = module.staticExports.some(({ entries }) =>
    entries.some(({ isType, moduleRequest }) => !isType && isReact(moduleRequest?.value)),
  )
  if (reexportsReact) return true

  let found = false
  new Visitor({
    ImportDeclaration({ source, importKind, specifiers }) {
      if (importKind === 'type' || !isReact(source.value)) return

      const onlyTypes =
        specifiers.length > 0 &&
        specifiers.every((specifier) => specifier.type === 'ImportSpecifier' && specifier.importKind === 'type')
      if (!onlyTypes) found = true
    },
    ImportExpression({ source }) {
      if (source.type === 'Literal' && isReact(source.value)) found = true
    },
  }).visit(program)

  return found
}

test('distinguishes runtime React dependencies from type-only imports', () => {
  const types = `
    import type { ReactNode } from 'react'
    import { type RefObject } from 'react'
    export type { Component } from 'react'
    type React = typeof import('react')
  `
  expect(importsReact('hooks.ts', types)).toBe(false)

  for (const source of [
    "import { type ReactNode, useState } from 'react'",
    "import * as React from 'react'",
    "import 'react'",
    "export { jsx } from 'react/jsx-runtime'",
    "const load = () => import('react')",
  ]) {
    expect(importsReact('hooks.ts', source), source).toBe(true)
  }
})

test('registers every core navigation module with a runtime React dependency as a client reference', () => {
  const directory = fileURLToPath(new URL('../../waypoint/src/navigation/', import.meta.url))
  const files = globSync('**/*.{ts,tsx,js,jsx,mts,mjs}', { cwd: directory, exclude: ['**/*.d.ts', '**/*.d.mts'] })
  const expected = files
    .filter((file) => importsReact(file, readFileSync(join(directory, file), 'utf8')))
    .map((file) => normalizePath(file).replace(/\.[^.]+$/, ''))

  expect([...navigationBoundaries].sort()).toEqual(expected.sort())
})
