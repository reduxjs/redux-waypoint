import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, test } from 'vitest'

import { checkExamples } from '../../../tools/docs-typecheck/compiler'
import { pageExamples } from '../../../tools/docs-typecheck/examples'

const root = join(import.meta.dirname, '../../..')
const fixtures = 'packages/waypoint/test/fixtures/docs-typecheck'

beforeAll(() => {
  // pnpm check already built these. A focused Vitest run on a fresh checkout needs the same public declarations.
  const packages = ['waypoint', 'waypoint-node', 'waypoint-server', 'waypoint-vite']
  if (packages.some((name) => !existsSync(join(root, 'packages', name, 'dist/index.d.mts')))) {
    execFileSync(process.env.npm_execpath ?? 'pnpm', ['build:packages'], { cwd: root })
  }
})

function check(path: string) {
  return spawnSync(process.execPath, ['tools/docs-typecheck/index.ts', join(fixtures, path)], {
    cwd: root,
    encoding: 'utf8',
  })
}

test('checks independent examples and related Waypoint modules across nested Markdown pages', () => {
  const result = check('valid')

  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('Checked 10 documentation examples')
})

test('maps errors from browser, server and supporting files to their original Markdown positions', () => {
  const result = check('invalid')
  const errors = result.stderr.replaceAll('\\', '/')

  expect(result.status).toBe(1)
  expect(errors).toContain(`${fixtures}/invalid/errors.md:4:9 (count.ts): error TS2322: Type 'string'`)
  expect(errors).toContain("errors.md:8:1 (products.tsx): error TS2591: Cannot find name 'process'")
  expect(errors).toContain("errors.md:12:1 (products.server.ts): error TS2584: Cannot find name 'document'")
  expect(errors).toContain('errors.md:16:1 (example.ts): error TS2578')
  expect(errors).toContain('errors.md:21:10 (example.ts): error TS2305')
  expect(errors).toContain('errors.md:26:17 (support.ts): error TS2304')
  expect(errors).not.toContain('.artifacts')

  // Both settings routes have the same filename. Neither the action nor the route ID should leak into the second.
  expect(errors).toContain('authoring.md:20:28 (settings.tsx): error TS2344')
  expect(errors).toContain('authoring.md:23:16 (settings.tsx): error TS2345')
  expect(errors).toContain("authoring.md:24:19 (settings.tsx): error TS2339: Property 'email'")
  expect(errors).toContain("authoring.md:47:20 (example.tsx): error TS2322: Type 'number'")
})

test('succeeds without a docs directory or checkable fences', () => {
  const result = check('missing')
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('No TypeScript examples found')

  const markdown = ['```ts no-check', 'missing()', '```', '', '````md', '```ts', 'missing()', '```', '````']
  expect(pageExamples('empty.md', markdown.join('\n'))).toEqual([])
})

test('keeps captions and highlighted text separate from checker options', () => {
  const markdown = ['~~~ts title="Using no-check" /with no-check inside/ showLineNumbers', 'missing()', '~~~']
  expect(pageExamples('page.md', markdown.join('\n'))).toMatchObject([[{ name: 'example.ts', code: 'missing()\n' }]])
})

test.each([
  'no-check=true',
  'checkpoint=starter',
  'checkpoint=starter title="routes.ts" group=shop',
  'checkpoint=../outside title="routes.ts"',
  'append',
  'route component',
  'route checkpoint=starter title="home.ts"',
  'group=cart title="item.ts" append',
  'group',
  'group=""',
  'group=one group=two',
  'title="unterminated.ts',
  'title="../outside.ts"',
  'title="/root.ts"',
  'title="node_modules/other.ts"',
  'title="view.tsx"',
])('rejects invalid fence metadata at the opening line (%s)', (metadata) => {
  const markdown = ['# Example', '', '```ts ' + metadata, 'const value = 1', '```'].join('\n')
  expect(() => pageExamples('page.md', markdown)).toThrow('page.md:3:')
})

test('rejects duplicate filenames within a group', () => {
  const fence = '```ts group=cart title="item.ts"\nexport const item = 1\n```'
  expect(() => pageExamples('page.md', fence + '\n\n' + fence)).toThrow('page.md:5: Duplicate file "item.ts"')
})

test('checks repeated excerpts against their checkpoint and reports drift at the opening fence', () => {
  const header = '```ts title="routes.ts" checkpoint="starter"'
  const source = [
    header,
    "import { defineRoutes, index } from '@reduxjs/waypoint'",
    '```',
    '',
    header,
    'export const routes = []',
    '```',
  ]
  const groups = pageExamples('shop.md', source.join('\n'))
  expect(groups).toHaveLength(1)
  expect(() => checkExamples(groups)).toThrow('shop.md:5: Example differs from starter/routes.ts')
})
