import type { Plugin } from 'vite'

import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, createBuilder, createServer, isRunnableDevEnvironment, normalizePath } from 'vite'
import { expect, test } from 'vitest'

import { defineRoutes, index, route } from '../../waypoint/src/index'
import { createPromiseReader } from '../../waypoint/src/modules/promise-reader'
import { createDefaultStore } from '../../waypoint/src/store'
import { waypoint } from '../src'
import { entries } from '../src/application'
import { clientViewSpecifier, routeModules } from '../src/route-modules'

const root = fileURLToPath(new URL('./fixtures/', import.meta.url))
const routes = defineRoutes([
  index('./index.tsx'),
  route('projects/:id', './project.tsx'),
  route('forwarded/:id', './forwarded.tsx'),
])

// Workspace tests run before package builds. The packed-consumer test resolves the same imports via npm exports.
const alias = [
  {
    find: '@reduxjs/waypoint/internal/selection',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/selection.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/navigation',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/navigation.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/hydration',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/hydration.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/server',
    replacement: fileURLToPath(new URL('../../waypoint/src/server/index.ts', import.meta.url)),
  },
  { find: '@reduxjs/waypoint', replacement: fileURLToPath(new URL('../../waypoint/src/index.ts', import.meta.url)) },
]

/** Record the client graph before the bundler can discard an accidentally imported server module. */
async function buildClient(source: string, routeFiles: readonly { file: string }[] = routes) {
  const entry = 'virtual:test-entry'
  const loaded = new Set<string>()
  const graph: Plugin = {
    name: 'test-client-graph',
    enforce: 'pre',
    resolveId: (id) => (id === entry ? '\0' + entry : null),
    load(id) {
      loaded.add(normalizePath(id))
      if (id === '\0' + entry) return source
    },
  }
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [graph, ...routeModules(routeFiles)],
    build: {
      write: false,
      sourcemap: true,
      minify: false,
      rolldownOptions: { input: entry, preserveEntrySignatures: 'strict', treeshake: false },
    },
  })
  if (Array.isArray(result) || !('output' in result)) throw new Error('Expected a client build')
  const chunks = result.output.filter((chunk) => chunk.type === 'chunk')
  const main = chunks.find((chunk) => chunk.isEntry)
  if (!main) throw new Error('Missing client entry')

  return { main, chunks, loaded: [...loaded] }
}

test('client builds keep route views and selectors without loading the server dependency graph', async () => {
  const { main, chunks, loaded } = await buildClient(`
    export { default } from '/project.tsx'
    export * from '/project.tsx'
    export { default as Index, select as selectIndex } from '/index.tsx'
    export { default as Forwarded } from '/forwarded.tsx'
  `)
  expect([...main.exports].sort()).toEqual([
    'Error',
    'Forwarded',
    'Index',
    'Pending',
    'default',
    'select',
    'selectIndex',
  ])
  expect(loaded.some((id) => id.endsWith('/shared.ts'))).toBe(true)
  expect(loaded.filter((id) => /\/(connection|database\.server)\.ts(?:\?|$)|node:path/.test(id))).toEqual([])

  const mapped = chunks.filter((chunk) => chunk.map?.sources.some((file) => file.includes('project.tsx')))
  expect(mapped.some((chunk) => chunk.map?.mappings)).toBe(true)
  for (const chunk of chunks) {
    expect(chunk.code).not.toMatch(/waypoint-loader-only|__vite-browser-external/)
    for (const source of chunk.map?.sourcesContent ?? []) expect(source).not.toContain('waypoint-loader-only')
  }
})

test('importing the loader from a client entry fails at build time', async () => {
  await expect(buildClient("export { loader } from '/project.tsx'")).rejects.toThrow(/loader.*(export|found)/is)
})

test.each([
  ['/database.server.ts', 'database.server.ts'],
  ['/connection.ts', 'database.server.ts'],
  ['/database.server.ts?raw', 'database.server.ts'],
  ['/detail.server.tsx', 'detail.server.tsx'],
])('client code cannot import server code through %s', async (file, diagnostic) => {
  await expect(buildClient(`import '${file}'`)).rejects.toThrow(diagnostic)
})

test('a client cannot request a route file as a raw asset', async () => {
  await expect(buildClient("export { default as source } from '/project.tsx?raw'")).rejects.toThrow(
    /route.*as an asset/i,
  )
})

test('browser imports of Node built-ins fail before Vite can generate a stub', async () => {
  await expect(buildClient("export { default as path } from 'node:path'")).rejects.toThrow(/Node built-in.*node:path/i)
})

test.each([
  ['ambiguous.tsx', /export \*|wildcard|export-all/i],
  ['unsafe.tsx', /references the server loader/],
  ['forwarded.tsx', /registered route|separate module/i],
])('rejects unsafe export separation in %s', async (file, diagnostic) => {
  await expect(buildClient(`export { default } from '/${file}'`, [{ file: './' + file }])).rejects.toThrow(diagnostic)
})

test('RSC runs local and re-exported data functions while SSR runs the matching views', async () => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias },
    plugins: [waypoint({ routes })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })

  try {
    const { rsc, ssr } = server.environments
    if (!rsc || !ssr || !isRunnableDevEnvironment(rsc) || !isRunnableDevEnvironment(ssr)) {
      throw new Error('Expected runnable RSC and SSR environments')
    }

    const client = server.environments.client
    const browserRoute = await client.transformRequest('/project.tsx')
    if (!browserRoute) throw new Error('Missing client response')
    expect(browserRoute.code).not.toContain('waypoint-loader-only')
    expect(JSON.stringify(browserRoute.map ?? null)).not.toContain('waypoint-loader-only')

    const facade = await client.moduleGraph.getModuleByUrl('/project.tsx')
    if (!facade) throw new Error('Missing client route')
    for (const imported of facade.importedModules) {
      const module = await client.transformRequest(imported.url)
      if (!module) throw new Error(`Missing client module ${imported.url}`)
      expect(module.code).not.toContain('waypoint-loader-only')
      expect(JSON.stringify(module.map ?? null)).not.toContain('waypoint-loader-only')
    }

    type Project = typeof import('./fixtures/project')
    type Index = typeof import('./fixtures/index')
    const route = await rsc.runner.import<Project>('/project.tsx')
    const index = await rsc.runner.import<Index>('/index.tsx')
    const forwarded = await rsc.runner.import<typeof import('./fixtures/forwarded')>('/forwarded.tsx')
    const store = createDefaultStore({ pattern: '/:id', pathname: '/42' })
    const params = { id: '42' }
    const args = { params, request: new Request('https://example.test/42'), store }
    const loaderData = route.loader(args)
    expect(loaderData).toEqual({ project: { name: '42' }, label: 'Project loaded' })

    const context = { params, loaderData, read: createPromiseReader().read }
    const data = route.select(store.getState(), context)
    expect(data).toEqual({ heading: 'Project 42' })
    expect(index.loader()).toEqual({ name: 'index' })
    expect(index.select()).toEqual({ heading: 'Project index' })
    expect(forwarded.loader(args)).toEqual(loaderData)
    expect(forwarded.select(store.getState(), context)).toEqual(data)
    for (const file of ['/project.tsx', '/forwarded.tsx']) {
      const view = await rsc.runner.import<Omit<Project, 'loader'>>(clientViewSpecifier(file))
      expect(view.select).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
      expect(view).not.toHaveProperty('loader')
    }
    expect(forwarded.default).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
    for (const view of [route.default, route.Pending, route.Error]) {
      expect(view).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
    }
    expect(index.default).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))

    const database = await ssr.runner.import<typeof import('./fixtures/database.server')>('/database.server.ts')
    expect(database.loadIndex()).toEqual({ name: 'index' })
    await expect(ssr.runner.import('/detail.server.tsx')).rejects.toThrow(/detail\.server\.tsx/)

    const ssrProject = await ssr.runner.import<Omit<Project, 'loader'>>('/project.tsx')
    expect(ssrProject).not.toHaveProperty('loader')
    expect(ssrProject.default({ params, data, loaderData, children: null })).toBe('Project 42')
    expect(ssrProject.Pending()).toBe('Project pending')
    expect(ssrProject.Error()).toBe('Project unavailable')
    expect(ssrProject.select(store.getState(), context)).toEqual(data)

    const ssrIndex = await ssr.runner.import<Omit<Index, 'loader'>>('/index.tsx')
    expect(ssrIndex.default()).toBe('Project index')
    expect(ssrIndex).not.toHaveProperty('loader')
  } finally {
    await server.close()
  }
})

test('a store module must default-export a factory', async () => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias },
    plugins: [waypoint({ routes, store: '../../package.json' })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })

  try {
    const rsc = server.environments.rsc
    if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')
    await expect(rsc.runner.import(entries.rsc)).rejects.toThrow(
      /store module.*package.json.*default-export a store factory/,
    )
  } finally {
    await server.close()
  }
})

/** Decode the built RSC entry's reference through the generated SSR manifest. A reference-shaped value alone
 * cannot tell us whether React can find and execute the forwarded view in the production output. */
test('the production Flight manifest resolves a view forwarded by another route', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const directory = await mkdtemp(join(artifacts, 'forwarded-'))

  try {
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias },
      plugins: [waypoint({ routes })],
      build: { outDir: directory },
    })
    await builder.buildApp()

    const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(
      pathToFileURL(join(directory, 'server.mjs')).href
    )
    const response = await handle(new Request('https://example.test/forwarded/42'))
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Project 42')
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
