import type { DiscoveryConfig } from '../src/application-discovery'

import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizePath } from 'vite'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../waypoint/src'
import { discoverApplication } from '../src/application-discovery'
import { discoverBuildState, sameBuildBindings } from '../src/build-state'
import { sourceAliases } from './source-aliases'

let config: DiscoveryConfig

beforeEach(async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'waypoint-discovery-')))
  config = {
    root,
    mode: 'development',
    publicDir: join(root, 'public'),
    resolve: { alias: sourceAliases, preserveSymlinks: false },
  }
})

afterEach(async () => {
  await rm(config.root, { recursive: true, force: true })
})

async function write(name: string, source: string) {
  const file = normalizePath(join(config.root, name))
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, source)
  return file
}

const view = 'export default function Card() { return <div /> }'
const managed = view + '\nexport function select() { return {} }'
const inputs = 'export type Inputs = { productId: string }'

test('only marked APIs are discovered alongside pages, including index and splat routes', async () => {
  const loader = 'export function loader() { return [] }'
  const parent = await write('routes/layout.server.tsx', `${view}\nexport const middleware = []`)
  const broken = await write('routes/broken.tsx', loader)
  await write('routes/helpers.ts', loader)
  const feed = await write('routes/projects/[id]/feed.api.ts', loader)
  const files = await write('routes/files/[...]/index.api.js', loader)
  const home = await write('routes/index.api.ts', loader)

  const { routes, routeFiles } = await discoverApplication(config)
  expect(routes).toStrictEqual(
    defineRoutes([
      layout('./routes/layout.server.tsx', [
        index('./routes/index.api.ts'),
        route('broken', './routes/broken.tsx'),
        route('files/*', './routes/files/[...]/index.api.js'),
        route('projects/:id/feed', './routes/projects/[id]/feed.api.ts'),
      ]),
    ]),
  )
  expect(routeFiles.apiIds).toEqual(new Set([feed, files, home]))
  expect(routeFiles.middlewareIds).toEqual(new Set([parent]))
  expect(routeFiles.clientIds).toEqual(new Set([broken]))
})

test('explicit manifests distinguish API loaders from .ts and .js views by their runtime exports', async () => {
  const feed = await write('feed.tsx', "export { loader } from './feed.server'\nexport type Pending = string")
  const list = await write('list.ts', 'export const loader = () => ({})\nexport default () => null')
  const page = await write('main.js', "export { Page as default, loader } from './page'")
  const routes = defineRoutes([index('./main.js'), route('list', './list.ts'), route('feed', './feed.tsx')])

  const { routeFiles, modules } = await discoverApplication(config, { routes })
  expect(routeFiles.apiIds).toEqual(new Set([feed]))
  expect(routeFiles.clientIds).toEqual(new Set([page, list]))
  expect(modules).toContainEqual({ kind: 'api', file: feed, mounts: [routes[2]] })
})

test.each(['actions', 'select', 'Pending', 'ErrorBoundary', 'default'])(
  'an API route cannot export %s',
  async (name) => {
    await write('routes/data.api.ts', `export const loader = () => []\nexport { view as ${name} } from './view'`)
    await expect(discoverApplication(config)).rejects.toThrow(new RegExp(`data.api.ts.*cannot export ${name}`))
  },
)

test('an API route needs a runtime loader and cannot have children or act as a layout', async () => {
  const file = await write('data.api.ts', 'export type loader = () => number')
  const routes = defineRoutes([index('./data.api.ts')])
  await expect(discoverApplication(config, { routes })).rejects.toThrow(/data\.api\.ts.*export a loader/)

  await writeFile(file, 'export const loader = () => 42')
  await write('page.tsx', view)
  const children = [route('page', './page.tsx')]
  const nested = defineRoutes([route('data', './data.api.ts', children)])
  const wrapped = defineRoutes([layout('./data.api.ts', [])])
  await expect(discoverApplication(config, { routes: nested })).rejects.toThrow(/data\.api\.ts.*children/)
  await expect(discoverApplication(config, { routes: wrapped })).rejects.toThrow(/data\.api\.ts.*layout/)
})

test('routes.ts supplies string references and tracks imported configuration without executing route modules', async () => {
  const file = await write(
    'pages/detail.server.tsx',
    "throw new Error('executed route')\nexport const routeId = 'detail'",
  )
  await write('routes/index.tsx', "export const routeId = 'ignored'")
  const dependency = await write('paths.ts', "export const path = 'products/:id'")
  await write(
    'routes.ts',
    `
    import { defineRoutes, route } from '@reduxjs/waypoint'
    import { path } from './paths'
    export const routes = defineRoutes([route(path, './pages/detail.server.tsx')])
  `,
  )

  const first = await discoverApplication(config)
  expect(first.application.candidates).toContain(dependency)
  expect(first.application.candidates).toContain(file)
  expect(first.modules).toStrictEqual([
    {
      kind: 'route',
      file,
      routeId: 'detail',
      mounts: defineRoutes([route('products/:id', './pages/detail.server.tsx')]),
    },
  ])

  await writeFile(dependency, "export const path = 'items/:itemId'")
  const next = await discoverApplication(config)
  expect(next.modules).toMatchObject([{ mounts: [{ pattern: '/items/:itemId' }] }])
})

test('explicit mounts retain their manifest identities and take precedence over managed components', async () => {
  await write('routes.ts', "throw new Error('unexpected config')")
  const file = await write(
    'components/Card.tsx',
    `${managed}\nexport const routeId = ('card' as const) satisfies string`,
  )
  const routes = defineRoutes([
    index('./components/Card.tsx'),
    route('cards/:id', './components/Card.tsx'),
    route('featured', 'components/Card.tsx'),
  ])

  const { modules } = await discoverApplication(config, { routes })
  expect(modules).toStrictEqual([{ kind: 'route', file, routeId: 'card', mounts: routes }])
})

test('custom directories preserve layout and server mounts and classify components by runtime exports', async () => {
  await write('routes.ts', "throw new Error('unexpected config')")
  const layout = await write('ui/pages/layout.jsx', 'export default () => null')
  const detail = await write('ui/pages/products/[id]/index.server.jsx', "export const routeId = 'product'")
  const card = await write('ui/cards/Card.tsx', `${inputs}\n${managed}`)
  const preview = await write('ui/cards/Preview.tsx', `export interface Inputs { productId: string }\n${managed}`)
  const shared = await write('ui/cards/Shared.tsx', `export type { Inputs } from './shared'\n${managed}`)
  const summary = await write('ui/cards/Summary.jsx', `export const Inputs = {}\n${managed}`)
  await write('components/Other.tsx', managed)
  await write('ui/cards/Ordinary.tsx', `${inputs}\nexport type loader = string\nexport interface Pending {}\n${view}`)
  await write('ui/cards/NoView.tsx', `${inputs}\nexport function loader() {}`)
  await write('ui/cards/Private.server.tsx', managed)

  const { modules } = await discoverApplication(config, { routesDir: 'ui/pages', componentsDir: 'ui/cards' })
  expect(modules).toStrictEqual([
    {
      kind: 'route',
      file: layout,
      routeId: undefined,
      mounts: [{ id: 0, parentId: null, kind: 'layout', pattern: '/', file: './ui/pages/layout.jsx' }],
    },
    {
      kind: 'route',
      file: detail,
      routeId: 'product',
      mounts: [
        {
          id: 1,
          parentId: 0,
          kind: 'route',
          pattern: '/products/:id',
          file: './ui/pages/products/[id]/index.server.jsx',
        },
      ],
    },
    { kind: 'component', file: card, hasInputs: true, reexportsInputs: false },
    { kind: 'component', file: preview, hasInputs: true, reexportsInputs: false },
    { kind: 'component', file: shared, hasInputs: true, reexportsInputs: true },
    { kind: 'component', file: summary, hasInputs: false, reexportsInputs: false },
  ])
})

test.each([
  "export const routeId = ''",
  "export const routeId = '   '",
  "export const routeId = '/todos'",
  'export const routeId = 42',
  'export const routeId = getName()',
  'export const routeId = `todos-${id}`',
  "export let routeId = 'todos'",
  "export { routeId } from './other'",
])('rejects an invalid route ID in the authored module for %s', async (source) => {
  await write('routes/todos.tsx', source)
  await expect(discoverApplication(config)).rejects.toThrow(/todos\.tsx.*nonempty string literal.*export const routeId/)
})

test('duplicate route IDs identify both distinct source files', async () => {
  const first = await write('routes/active.tsx', "export const routeId = 'todos'")
  const second = await write('routes/all.server.tsx', "export const routeId = 'todos'")
  await expect(discoverApplication(config)).rejects.toThrow(`Duplicate routeId "todos" in "${first}" and "${second}"`)
})

test('adding, renaming and removing a route changes the module snapshot', async () => {
  const file = await write('routes/first.tsx', 'export type routeId = string')
  const first = await discoverApplication(config)
  expect(first.modules).toMatchObject([{ file, routeId: undefined, mounts: [{ pattern: '/first' }] }])
  expect(first.application.candidates).toContain(file)

  const renamed = join(config.root, 'routes/second.tsx')
  await rename(file, renamed)
  expect((await discoverApplication(config)).modules).toMatchObject([
    { file: normalizePath(renamed), mounts: [{ pattern: '/second' }] },
  ])

  await rm(renamed)
  expect((await discoverApplication(config)).modules).toEqual([])
})

test('route IDs change runtime bindings while type-only Inputs and implementation edits do not', async () => {
  const routeFile = await write('routes/index.tsx', 'export function loader() { return 1 }')
  const component = await write('components/Card.tsx', view)
  const ordinary = await discoverBuildState(config, {})
  expect(ordinary.modules).toHaveLength(1)

  await writeFile(component, managed)
  const before = await discoverBuildState(config, {})
  expect(before.modules).toMatchObject([{ routeId: undefined }, { hasInputs: false }])
  expect(sameBuildBindings(before, ordinary)).toBe(false)

  await writeFile(routeFile, 'export function loader() { return 2 }')
  await writeFile(component, managed.replace('return {}', 'return { title: "Edited" }'))
  const edited = await discoverBuildState(config, {})
  expect(edited.modules).toStrictEqual(before.modules)
  expect(sameBuildBindings(edited, before)).toBe(true)

  await writeFile(routeFile, "export const routeId = 'home'")
  const named = await discoverBuildState(config, {})
  expect(named.modules).toMatchObject([{ routeId: 'home' }, { hasInputs: false }])
  expect(sameBuildBindings(named, before)).toBe(false)

  await writeFile(component, `${inputs}\n${managed}`)
  const typed = await discoverBuildState(config, {})
  expect(typed.modules).toMatchObject([{ routeId: 'home' }, { hasInputs: true }])
  expect(sameBuildBindings(typed, named)).toBe(true)

  await writeFile(component, managed)
  expect((await discoverApplication(config)).modules).toStrictEqual(named.modules)
  await writeFile(routeFile, '')
  await writeFile(component, view)
  expect((await discoverApplication(config)).modules).toStrictEqual(ordinary.modules)
})
