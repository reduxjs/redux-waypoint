import type { WaypointOptions } from '../src'

import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { defineRoutes, index, route } from '../../waypoint/src'
import { waypoint } from '../src'
import { typegen } from '../src/typegen'
import { sourceAliases } from './source-aliases'

let root: string
let output: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'waypoint-typegen-')))
  output = join(root, 'waypoint.d.ts')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function write(name: string, source: string) {
  const file = join(root, name)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, source)
}

function run(operation: 'check' | 'write', options?: WaypointOptions) {
  return typegen(operation, {
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: waypoint(options),
    resolve: { alias: sourceAliases },
  })
}

test.each(['routes.ts', 'routes.js'])(
  'evaluates %s once with resolved aliases and groups repeated mounts',
  async (file) => {
    const record = join(root, 'runs.txt')
    await write('server.ts', "throw new Error('executed server entry')")
    await write('pages/detail.server.tsx', "throw new Error('executed route')\nexport const routeId = 'item-detail'")
    await write('routes/index.tsx', "export const routeId = 'ignored'")
    await write(
      file,
      `
        import { appendFileSync } from 'node:fs'
        import { defineRoutes, index, route } from '@reduxjs/waypoint'

        appendFileSync(${JSON.stringify(record)}, 'run')
        export const routes = defineRoutes([index('./pages/detail.server.tsx'), route('item', 'pages/detail.server.tsx')])
      `,
    )

    await run('write')
    expect(await readFile(record, 'utf8')).toBe('run')
    const source = await readFile(output, 'utf8')
    expect(source).not.toContain('ignored')
    expect(source.match(/namespace Route/g)).toHaveLength(1)
    expect(source.match(/'item-detail':/g)).toHaveLength(1)
    expect(source).toContain("'item-detail': typeof import('./pages/detail.server.tsx')")

    await run('check')
    expect(await readFile(record, 'utf8')).toBe('runrun')
  },
)

test('uses custom directories or an explicit manifest in preference to the conventional configuration', async () => {
  await write('routes.ts', "throw new Error('unexpected configuration')")
  await write('ui/pages/index.tsx', 'export default () => null')
  await write('other.ts', "export const routeId = 'other'")
  await write('ui/cards/shared.ts', 'export type Inputs = { productId: string }')
  await write(
    'ui/cards/Card.tsx',
    `export type { Inputs } from './shared'
     export function loader() { return {} }
     export default () => null`,
  )

  await run('write', { routesDir: 'ui/pages', componentsDir: 'ui/cards' })
  const source = await readFile(output, 'utf8')
  expect(source).toContain("declare module './ui/pages/index.tsx'")
  expect(source).toContain("type Inputs = W.ReexportedInputs<import('./ui/cards/Card.tsx').Inputs>")
  expect(source).not.toContain('NamedRouteModules')

  await run('write', { routes: defineRoutes([index('./other.ts')]) })
  const explicit = await readFile(output, 'utf8')
  expect(explicit).toContain("other: typeof import('./other.ts')")
  expect(explicit).not.toContain('ui/')
})

test('local input edits need no regeneration while export lists require an explicit type import', async () => {
  const card = 'components/Card.tsx'
  const view = 'export function loader() { return {} }\nexport default () => null'
  await write(card, view)
  await run('write')
  const original = await readFile(output, 'utf8')

  await write(card, `export interface Inputs { id: string }\n${view}`)
  await run('check')
  await write(card, `export type Inputs = { title: string }\n${view}`)
  await run('check')

  await write(card, `type Fields = { id: string }\nexport type { Fields as Inputs }\n${view}`)
  await expect(run('check')).rejects.toThrow(/out of date.*waypoint typegen/)
  expect(await readFile(output, 'utf8')).toBe(original)
  await run('write')
  expect(await readFile(output, 'utf8')).toContain("W.ReexportedInputs<import('./components/Card.tsx').Inputs>")

  await write(card, view)
  await expect(run('check')).rejects.toThrow(/out of date.*waypoint typegen/)
  await run('write')
  expect(await readFile(output, 'utf8')).toBe(original)
})

test('checks missing, current and stale output without writes and skips unchanged generation', async () => {
  await write('routes/index.tsx', "export const routeId = 'home'")
  await expect(run('check')).rejects.toThrow(/missing.*waypoint typegen/)
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })

  await run('write')
  const original = await readFile(output, 'utf8')
  await utimes(output, 1, 1)
  await run('check')
  await run('write')
  expect((await stat(output)).mtimeMs).toBe(1000)

  await write('routes/index.tsx', "export const routeId = 'renamed'")
  await expect(run('check')).rejects.toThrow(/out of date.*waypoint typegen/)
  expect(await readFile(output, 'utf8')).toBe(original)
  expect((await stat(output)).mtimeMs).toBe(1000)

  await run('write')
  expect(await readFile(output, 'utf8')).toContain("renamed: typeof import('./routes/index.tsx')")
  await run('check')
})

test('leaves declarations checked out with Windows line endings unchanged', async () => {
  await run('write')
  const checkout = (await readFile(output, 'utf8')).replaceAll('\n', '\r\n')
  await writeFile(output, checkout)

  await run('check')
  await run('write')
  expect(await readFile(output, 'utf8')).toBe(checkout)
})

test('preserves the last successful file if discovery fails', async () => {
  await write('routes/index.tsx', "export const routeId = 'home'")
  await run('write')
  const original = await readFile(output, 'utf8')

  await write('routes/other.tsx', "export const routeId = 'home'")
  await expect(run('write')).rejects.toThrow(/Duplicate routeId/)
  expect(await readFile(output, 'utf8')).toBe(original)
})

test('keeps distinct explicitly mounted sources with the same basename', async () => {
  await write('routes/index.tsx', "export const routeId = 'home'")
  await write('routes/index.ts', "export const routeId = 'other'")
  const routes = defineRoutes([index('./routes/index.tsx'), route('other', './routes/index.ts')])

  await run('write', { routes })
  const source = await readFile(output, 'utf8')
  expect(source).toContain("home: typeof import('./routes/index.tsx')")
  expect(source).toContain("other: typeof import('./routes/index.ts')")
})

test('reports invalid generated content and only repairs it on an explicit write', async () => {
  await run('write')
  const original = await readFile(output, 'utf8')
  const invalid = original + 'declare module {'
  await writeFile(output, invalid)

  await expect(run('check')).rejects.toThrow(/out of date.*waypoint typegen/)
  expect(await readFile(output, 'utf8')).toBe(invalid)
  await run('write')
  expect(await readFile(output, 'utf8')).toBe(original)
})

test('leaves an unrelated declaration file untouched in both modes', async () => {
  const original = 'declare const userAuthored: string\n'
  await writeFile(output, original)

  await expect(run('check')).rejects.toThrow(/Move it aside.*waypoint typegen/)
  await expect(run('write')).rejects.toThrow(/Move it aside.*waypoint typegen/)
  expect(await readFile(output, 'utf8')).toBe(original)
})

test('requires the application plugin', async () => {
  await expect(typegen('write', { root, configFile: false })).rejects.toThrow(/Add waypoint\(\)/)
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
})
