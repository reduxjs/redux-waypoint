import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync, Visitor } from 'oxc-parser'
import { expect, test } from 'vitest'

function authoredDirectives(file: string, source: string) {
  const found: string[] = []

  const visitor = new Visitor({
    ExpressionStatement(node) {
      // Erasing an import type can turn a later standalone string into the first JS statement.
      const { expression } = node
      if (expression.type !== 'Literal' || typeof expression.value !== 'string') return

      if (/^use (?:client|server|cache(?::.*)?)$/.test(expression.value)) {
        const line = source.slice(0, node.start).split('\n').length
        found.push(`${file}:${line} (${expression.value})`)
      }
    },
  })

  visitor.visit(parseSync(file, source).program)

  return found
}

test('detects module and function RSC prologues and allows ordinary string data', () => {
  const source = [
    '/* boundary */ "use client";',
    'async function action() { "use server"; }',
    'const cached = () => { "use cache: private"; }',
    'const message = "use server";',
    'function strict() { "use strict"; }',
    'import type { Store } from "./store";',
    '"use client";',
  ].join('\n')

  expect(authoredDirectives('test.ts', source)).toEqual([
    'test.ts:1 (use client)',
    'test.ts:2 (use server)',
    'test.ts:3 (use cache: private)',
    'test.ts:7 (use client)',
  ])
})

test('Waypoint packages and examples use build-owned RSC boundaries', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url))
  const files = globSync('{packages,examples,test}/**/*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}', {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**', '**/.artifacts/**', '**/coverage/**'],
  })
  expect(files.length).toBeGreaterThan(0)

  const violations = files.flatMap((file) => authoredDirectives(file, readFileSync(join(root, file), 'utf8')))

  expect(violations).toEqual([])
})
