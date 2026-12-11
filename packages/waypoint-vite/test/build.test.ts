import type { InlineConfig, Plugin } from 'vite'

import type { BuildModules } from '../src/build-state'

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, createBuilder, createServer, isRunnableDevEnvironment, normalizePath, resolveConfig } from 'vite'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, route } from '../../waypoint/src/index'
import { createPromiseReader } from '../../waypoint/src/modules/promise-reader'
import { createRequestContext } from '../../waypoint/src/request-context'
import { waypoint } from '../src'
import { entries } from '../src/application-entries'
import { discoverComponents } from '../src/component-files'
import { clientViewSpecifier } from '../src/module-ids'
import { resolveRouteFiles, routeModules } from '../src/route-modules'
import { sourceAliases } from './source-aliases'

const root = fileURLToPath(new URL('./fixtures/', import.meta.url))
const routes = defineRoutes([
  index('./index.tsx'),
  route('projects/:id', './project.tsx'),
  route('forwarded/:id', './forwarded.tsx'),
])

/** Fixture code that must stay out of client builds has one of these markers. */
const serverOnly = /waypoint-(?:loader|middleware|action)-only/

/** Record the client graph before the bundler can discard an accidentally imported server module. */
async function buildClient(source: string, routeFiles: readonly { file: string }[] = routes, appRoot = root) {
  const entry = 'virtual:test-entry'
  const loaded = new Set<string>()
  let modules: BuildModules

  const graph: Plugin = {
    name: 'test-client-graph',

    configResolved(config) {
      const routes = resolveRouteFiles(config, routeFiles)
      const path = join(appRoot, 'components')
      const components = discoverComponents(config, new Set(routes.byFilename.values()), path)
      modules = {
        componentsDir: { path, physical: path },
        components,
        splitModules: new Set([...routes.clientIds, ...components.keys()]),
      }
    },

    enforce: 'pre',

    resolveId: (id) => (id === entry ? '\0' + entry : null),

    load(id) {
      loaded.add(normalizePath(id))
      if (id === '\0' + entry) return source
    },
  }

  const result = await build({
    root: appRoot,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [graph, ...routeModules(() => modules)],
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
    'ErrorBoundary',
    'Forwarded',
    'Index',
    'Pending',
    'default',
    'select',
    'selectIndex',
  ])

  expect(loaded.some((id) => id.endsWith('/shared.ts'))).toBe(true)
  expect(loaded.filter((id) => /\/(connection|database\.server|index\.schema)\.ts(?:\?|$)|node:path/.test(id))).toEqual(
    [],
  )

  expect(loaded.some((id) => id.includes('/valibot/'))).toBe(false)

  const mapped = chunks.filter((chunk) => chunk.map?.sources.some((file) => file.includes('project.tsx')))
  expect(mapped.some((chunk) => chunk.map?.mappings)).toBe(true)

  for (const chunk of chunks) {
    expect(chunk.code).not.toMatch(serverOnly)
    expect(chunk.code).not.toContain('__vite-browser-external')
    for (const source of chunk.map?.sourcesContent ?? []) expect(source).not.toMatch(serverOnly)
  }
})

test('managed component views retain ordinary JSX dependencies and exclude their server code before tree shaking', async () => {
  const { loaded, chunks, main } = await buildClient(
    "export * from '/components/ProjectBadge.tsx'; export { default } from '/components/ProjectBadge.tsx'",
  )

  expect(main.exports.sort()).toEqual(['default', 'select'])
  expect(loaded.some((id) => id.endsWith('/components/Label.tsx'))).toBe(true)
  expect(loaded.some((id) => id.includes('badge.server') || id.includes('waypoint-component-data'))).toBe(false)

  for (const chunk of chunks) expect(chunk.code).not.toMatch(/component-loader-only|__vite-browser-external/)
})

test.each(['raw', 'url', 'waypoint-component-data'])(
  'a browser import cannot retrieve managed component source through ?%s',
  async (query) => {
    await expect(buildClient(`import '/components/ProjectBadge.tsx?${query}'`)).rejects.toThrow(
      /as an asset|only available on the server/,
    )
  },
)

test.each(['middleware', 'actions'])('a managed component cannot export %s', async (name) => {
  const app = await mkdtemp(join(root, `.component-${name}-`))

  try {
    await mkdir(join(app, 'components'))
    await writeFile(
      join(app, 'components', 'Guarded.tsx'),
      `export const ${name} = []\nexport default function Guarded() { return null }`,
    )

    await expect(buildClient("export { default } from '/components/Guarded.tsx'", [], app)).rejects.toThrow(
      `managed component "components/Guarded.tsx": Declare ${name}`,
    )
  } finally {
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
})

const componentRequests = fileURLToPath(new URL('./fixtures/component-requests/', import.meta.url))

test('a browser-loadable component keeps its props schema and its validator out of the client build', async () => {
  const { main, chunks, loaded } = await buildClient(
    "export * from '/components/ProjectSummary.tsx'; export { default } from '/components/ProjectSummary.tsx'",
    [{ file: './page.tsx' }],
    componentRequests,
  )

  expect(main.exports.sort()).toEqual(['default', 'select'])
  expect(loaded.filter((id) => id.endsWith('/summary.schema.tsx') || id.includes('/valibot/'))).toEqual([])
  for (const chunk of chunks) expect(chunk.code).not.toContain('waypoint-props-only')
})

test('a component facade loads in the browser only when the component declares props for its loader', async () => {
  const { chunks } = await buildClient(
    `
    export { default as ProjectSummary } from '/components/ProjectSummary.tsx'
    export { default as SummaryHeading } from '/components/SummaryHeading.tsx'
    export { default as VisitCount } from '/components/VisitCount.tsx'
  `,
    [{ file: './page.tsx' }],
    componentRequests,
  )

  const code = chunks.map((chunk) => chunk.code).join('\n')
  const loading = Object.fromEntries(
    Array.from(code.matchAll(/bindComponent\("components\/(\w+)\.tsx", \w+, "(\w+)"\)/g), ([, name, mode]) => [
      name,
      mode,
    ]),
  )

  expect(loading).toEqual({ ProjectSummary: 'browser', SummaryHeading: 'server', VisitCount: 'none' })
})

/** Build a browser import of `components/Picker.tsx` in an app with these files, relative to its root. */
async function buildComponentApp(files: Record<string, string>, routeFiles: readonly { file: string }[] = []) {
  const app = await mkdtemp(join(root, '.component-props-'))

  try {
    for (const [file, code] of Object.entries(files)) {
      await mkdir(join(app, file, '..'), { recursive: true })
      await writeFile(join(app, file), code)
    }

    return await buildClient("export { default } from '/components/Picker.tsx'", routeFiles, app)
  } finally {
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}

const pickerProps = `
  import * as v from 'valibot'
  export const pickerProps = v.strictObject({ projectId: v.literal('waypoint-props-only') })
`

const pickerView = `
  export function loader({ props }) { return { projectId: props.projectId } }
  export default function Picker({ projectId }) { return projectId }
`

test('a component without a loader cannot export props', async () => {
  await expect(
    buildComponentApp({
      'components/Picker.tsx': 'export const props = {}\nexport default function Picker() { return null }',
    }),
  ).rejects.toThrow('managed component "components/Picker.tsx": A props schema requires a loader.')
})

test('a malformed managed props schema fails when the built handler starts', async () => {
  const app = await mkdtemp(join(root, '.component-props-'))
  const output = join(app, 'dist')

  try {
    await mkdir(join(app, 'components'))
    await writeFile(
      join(app, 'components/Card.tsx'),
      `
      export const props = { '~standard': { version: 2, validate(value) { return { value } } } }
      export function loader() { return {} }
      export default function Card() { return null }
    `,
    )
    const builder = await createBuilder({
      root: app,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
      plugins: [waypoint({ routes: defineRoutes([]) })],
      build: { outDir: output },
    })
    await builder.buildApp()

    await expect(import(pathToFileURL(join(output, 'server.mjs')).href)).rejects.toThrow(
      'Managed component "components/Card.tsx" must export props as a Standard Schema V1 validator.',
    )
  } finally {
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('a route cannot export props', async () => {
  await expect(
    buildRegisteredRoute("export { search as props } from '../index.schema'\nexport default () => null"),
  ).rejects.toThrow(/route module ".*route\.tsx": Only managed components receive caller props\./)
})

test.each([
  [
    'a server module',
    { 'components/picker.server.ts': pickerProps },
    "export { pickerProps as props } from './picker.server'",
  ],
  [
    'a shared schema module',
    { 'components/picker.schema.ts': pickerProps },
    "export { pickerProps as props } from './picker.schema'",
  ],
  [
    'another managed component',
    {
      'components/Source.tsx': `${pickerProps}\nexport { pickerProps as props }\n${pickerView.replace('Picker', 'Source')}`,
    },
    "export { props } from './Source'",
  ],
])(
  'a component can forward props from %s without loading the schema in the client',
  async (_source, files, forward) => {
    const { loaded, chunks } = await buildComponentApp({ ...files, 'components/Picker.tsx': forward + pickerView })

    expect(loaded.filter((id) => /\.(?:server|schema)\.ts$|\/valibot\//.test(id))).toEqual([])
    for (const chunk of chunks) expect(chunk.code).not.toContain('waypoint-props-only')
  },
)

test.each([
  [
    'a plain module',
    { 'components/labels.ts': "export const title = 'Title'" },
    "export { title as props } from './labels'",
  ],
  [
    'another export of a managed component',
    { 'components/Source.tsx': `export const select = () => ({})\n${pickerView.replace('Picker', 'Source')}` },
    "export { select as props } from './Source'",
  ],
  [
    'the params of a registered route',
    { 'route.tsx': `${pickerProps}\nexport { pickerProps as params }\nexport default () => null` },
    "export { params as props } from '../route'",
  ],
])('a component cannot forward props from %s', async (_source, files, forward) => {
  const routeFiles = 'route.tsx' in files ? [{ file: './route.tsx' }] : []

  await expect(
    buildComponentApp({ ...files, 'components/Picker.tsx': forward + pickerView }, routeFiles),
  ).rejects.toThrow(
    /managed component ".*Picker\.tsx": Forwarded props must come from a \.server module, a shared \.schema module, or the props of another managed component\./,
  )
})

test.each(['loader', 'middleware', 'actions'])(
  'importing the %s from a client entry fails at build time',
  async (name) => {
    await expect(buildClient(`export { ${name} } from '/project.tsx'`)).rejects.toThrow(
      new RegExp(`${name}.*(export|found)`, 'is'),
    )
  },
)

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

/** Use a real registered route so aliases, namespace members, and forwards go through Vite resolution. */
async function buildRegisteredRoute(code: string) {
  const directory = await mkdtemp(join(root, '.registered-route-'))
  const file = join(directory, 'route.tsx')
  try {
    await writeFile(file, code)
    const path = normalizePath(relative(root, file))
    return await buildClient(`export { default } from ${JSON.stringify('/' + path)}`, [
      ...routes,
      { file: './' + path },
    ])
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
}

test('a route can explicitly leave params and search undefined', async () => {
  const { main } = await buildRegisteredRoute(
    'export const params = undefined, search = undefined; export default () => null',
  )

  expect(main.exports).toEqual(['default'])
})

test('forwarding a registered schema keeps its implementation out of a view using another export', async () => {
  const { loaded, chunks } = await buildRegisteredRoute(`
    import * as other from '../index'
    const source = other
    export const params = source['search']
    export default () => source.select()
  `)

  expect(loaded.some((id) => id.endsWith('/shared.ts'))).toBe(true)
  expect(loaded.filter((id) => id.endsWith('/index.schema.ts') || id.includes('/valibot/'))).toEqual([])
  expect(chunks.map((chunk) => chunk.code).join('\n')).toContain('Project ')
})

test('a browser consumer can explicitly import validation from a shared schema companion', async () => {
  const { main, loaded } = await buildClient("export { search as validateFilters } from '/index.schema.ts'")
  expect(main.exports).toEqual(['validateFilters'])
  expect(loaded.some((id) => id.includes('/valibot/'))).toBe(true)
})

test('import spellings that Vite resolves to the same schema cannot evade the view check', async () => {
  await expect(
    buildRegisteredRoute(`
    export { search as params } from '../index.schema'
    import * as other from '/index.schema.ts'
    export default () => other.search
  `),
  ).rejects.toThrow(/params schema/)
})

test('an unsplit module cannot forward a private validator alongside a client-used export', async () => {
  await expect(
    buildRegisteredRoute(`
    export { filter as search, label as default } from '../mixed-validation'
  `),
  ).rejects.toThrow(/Forwarded search.*shared .schema module/)
})

test('forwarding a private schema never makes its server module importable by the view', async () => {
  await expect(
    buildRegisteredRoute(`
    import * as db from '../database.server'
    export const params = db.projectParams
    export default () => db.lookup('42')
  `),
  ).rejects.toThrow(/Server-only module imported.*database.server/)
})

test('a public export of a registered route is not a server-owned schema', async () => {
  await expect(
    buildRegisteredRoute(`
    import * as other from '../project'
    export const search = other.select
    export default () => null
  `),
  ).rejects.toThrow(/Forwarded search.*schema export of another registered route/)
})

test.each([
  ['middleware from a server module', "export { viewerMiddleware as middleware } from '../viewer.server'"],
  ['middleware from another registered route', "export { middleware } from '../project'"],
  ['actions from another registered route', "export { actions } from '../project'"],
])('a route can forward %s without loading it in the client', async (_source, forward) => {
  const { loaded, chunks } = await buildRegisteredRoute(`${forward}\nexport default () => null`)

  expect(loaded.filter((id) => /\/(?:project\.tsx|viewer\.server\.ts)(?:\?|$)/.test(id))).toEqual([])
  for (const chunk of chunks) expect(chunk.code).not.toMatch(serverOnly)
})

test.each([
  ['a shared schema module', "export { search as middleware } from '../index.schema'"],
  ['a plain module', "export { title as middleware } from '../shared'"],
  ['another export of a registered route', "export { select as middleware } from '../project'"],
  [
    'a member of a registered route export',
    "import { middleware as guards } from '../project'\nexport const middleware = guards.list",
  ],
])('a route cannot forward middleware from %s', async (_source, forward) => {
  await expect(buildRegisteredRoute(`${forward}\nexport default () => null`)).rejects.toThrow(
    /Forwarded middleware.*a \.server module or the middleware of another registered route/,
  )
})

test('a server-only route that exports actions fails before it serves a request', async () => {
  const directory = await mkdtemp(join(root, '.registered-route-'))
  const file = join(directory, 'report.server.tsx')
  await writeFile(file, 'export const actions = {}\nexport default () => null')

  const path = './' + normalizePath(relative(root, file))
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes: defineRoutes([route('report', path)]) })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })

  try {
    const rsc = server.environments.rsc
    if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')

    await expect(rsc.runner.import(entries.rsc)).rejects.toThrow(`Server-only route "${path}" cannot export actions`)
  } finally {
    await server.close()
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('a route that forwards a missing server module member fails before it serves a request', async () => {
  // The server module exports `viewerMiddleware`, so this member is undefined. Vite doesn't typecheck the route, and
  // the production build only warns about the missing member.
  const directory = await mkdtemp(join(root, '.registered-route-'))
  const file = join(directory, 'route.tsx')
  await writeFile(
    file,
    `
    import * as viewer from '../viewer.server'
    export const middleware = viewer.middlewares
    export default () => null
  `,
  )

  const path = './' + normalizePath(relative(root, file))
  const failure = `Route module "${path}" must export middleware as an array of functions.`
  const config: InlineConfig = {
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes: defineRoutes([route('guarded', path)]) })],
  }

  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const output = await mkdtemp(join(artifacts, 'missing-middleware-'))
  const server = await createServer({ ...config, server: { middlewareMode: true, hmr: false, watch: null } })

  try {
    const rsc = server.environments.rsc
    if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')

    await expect(rsc.runner.import(entries.rsc)).rejects.toThrow(failure)

    const builder = await createBuilder({ ...config, build: { outDir: output } })
    await builder.buildApp()

    await expect(import(pathToFileURL(join(output, 'server.mjs')).href)).rejects.toThrow(failure)
  } finally {
    await server.close()
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
    await rm(output, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('RSC runs local and re-exported data functions while SSR runs the matching views', async () => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })

  try {
    const { rsc, ssr } = server.environments
    if (!rsc || !ssr || !isRunnableDevEnvironment(rsc) || !isRunnableDevEnvironment(ssr)) {
      throw new Error('Expected runnable RSC and SSR environments')
    }

    const api = await rsc.runner.import<typeof import('@reduxjs/waypoint')>('@reduxjs/waypoint')
    for (const clientExport of [api.Link, api.useNavigate, api.useNavigation, api.useRevalidate]) {
      expect(clientExport).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
    }

    const client = server.environments.client
    const browserRoute = await client.transformRequest('/project.tsx')
    if (!browserRoute) throw new Error('Missing client response')

    expect(browserRoute.code).not.toMatch(serverOnly)
    expect(JSON.stringify(browserRoute.map ?? null)).not.toMatch(serverOnly)

    const facade = await client.moduleGraph.getModuleByUrl('/project.tsx')
    if (!facade) throw new Error('Missing client route')

    for (const imported of facade.importedModules) {
      const module = await client.transformRequest(imported.url)
      if (!module) throw new Error(`Missing client module ${imported.url}`)

      expect(module.code).not.toMatch(serverOnly)
      expect(JSON.stringify(module.map ?? null)).not.toMatch(serverOnly)
    }

    type Project = typeof import('./fixtures/project')
    type ProjectView = Omit<Project, 'loader' | 'middleware' | 'actions'>
    type Index = typeof import('./fixtures/index')

    const route = await rsc.runner.import<Project>('/project.tsx')
    const index = await rsc.runner.import<Index>('/index.tsx')
    const forwarded = await rsc.runner.import<typeof import('./fixtures/forwarded')>('/forwarded.tsx')
    expect(await forwarded.params['~standard'].validate({ id: '42' })).toMatchObject({ value: { id: '42' } })
    expect(await forwarded.search['~standard'].validate({ size: '2' })).toMatchObject({ value: { size: 2 } })

    const location = { pattern: '/:id', pathname: '/42' }
    expect(api.defineRoutes([api.route(':id', './project.tsx')])[0]?.pattern).toBe(location.pattern)
    const store = api.defineStore()(location)
    const inputs = { params: { id: '42' }, search: {} }
    const request = new Request('https://example.test/42')
    const args = { ...inputs, request, store, context: createRequestContext().loaders }
    const loaderData = route.loader(args)

    expect(loaderData).toEqual({ project: { name: '42' }, label: 'Project loaded' })

    const routeData = () => {
      throw new Error('The fixture reads no other route.')
    }
    const context = { ...inputs, loaderData, read: createPromiseReader().read, routeData }
    const data = route.select(store.getState(), context)

    expect(data).toEqual({ heading: 'Project 42' })
    expect(index.loader()).toEqual({ name: 'index' })
    expect(index.select()).toEqual({ heading: 'Project index' })
    expect(forwarded.loader(args)).toEqual(loaderData)
    expect(forwarded.select(store.getState(), context)).toEqual(data)
    expect(route.middleware).toEqual([expect.any(Function)])
    expect(forwarded.middleware).toBe(route.middleware)
    expect(route.actions.rename.handler({ name: 'Renamed' }, args)).toEqual({
      name: 'Renamed',
      source: expect.any(String),
    })
    expect(forwarded.actions).toBe(route.actions)

    for (const file of ['/project.tsx', '/forwarded.tsx']) {
      const view = await rsc.runner.import<ProjectView>(clientViewSpecifier(file))
      expect(view.select).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
      expect(view).not.toHaveProperty('loader')
      expect(view).not.toHaveProperty('middleware')
      expect(view).not.toHaveProperty('actions')
    }

    expect(forwarded.default).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
    for (const view of [route.default, route.Pending, route.ErrorBoundary]) {
      expect(view).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))
    }
    expect(index.default).toHaveProperty('$$typeof', Symbol.for('react.client.reference'))

    // SSR renders the same views as the browser, so it refuses server helpers as the browser does.
    await expect(ssr.runner.import('/database.server.ts')).rejects.toThrow(/database\.server\.ts/)
    await expect(ssr.runner.import('/detail.server.tsx')).rejects.toThrow(/detail\.server\.tsx/)

    const ssrProject = await ssr.runner.import<ProjectView>('/project.tsx')

    expect(ssrProject).not.toHaveProperty('loader')
    expect(ssrProject).not.toHaveProperty('middleware')
    expect(ssrProject).not.toHaveProperty('actions')
    const actions = { rename: () => Promise.reject(new Error('Rendering never calls an action.')) }
    expect(ssrProject.default({ ...inputs, data, loaderData, actions, children: null })).toBe('Project 42')
    expect(ssrProject.Pending()).toBe('Project pending')
    expect(ssrProject.ErrorBoundary()).toBe('Project unavailable')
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
    resolve: { alias: sourceAliases },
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

test('the browser’s dependency scan starts at the store module, alongside the entries an app adds', async () => {
  async function clientDependencies(store?: string) {
    const config = await resolveConfig(
      {
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [waypoint(store === undefined ? { routes } : { routes, store })],
        optimizeDeps: { entries: ['tools/*.ts'], include: ['valibot'] },
      },
      'serve',
    )

    return config.environments.client?.optimizeDeps
  }

  // Vite reads each entry as a glob, so the store's path escapes the characters a glob reads specially.
  const withStore = await clientDependencies('./(shared)/store.ts')
  expect(withStore?.entries).toEqual(['tools/*.ts', '\\(shared\\)/store.ts'])
  expect(withStore?.include).toContain('valibot')

  // Without a store, the browser entry imports only Waypoint's runtime, whose dependencies Waypoint prebundles.
  expect((await clientDependencies())?.entries).toEqual(['tools/*.ts'])
})

test('the application middleware option must name a module', async () => {
  // @ts-expect-error The option names a module. A JavaScript configuration could pass the middleware itself.
  const plugins = waypoint({ routes, middleware: [] })

  await expect(resolveConfig({ root, configFile: false, plugins }, 'build')).rejects.toThrow(
    'Expected a middleware module filename in the Waypoint configuration.',
  )
})

test('the application middleware module must be a .server module', async () => {
  const plugins = waypoint({ routes, middleware: './shared.ts' })

  await expect(resolveConfig({ root, configFile: false, plugins }, 'build')).rejects.toThrow(
    'Waypoint middleware module "./shared.ts" must be a .server module, such as middleware.server.ts.',
  )
})

test('the application middleware module must export middleware', async () => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes, middleware: './viewer.server.ts' })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })

  try {
    const rsc = server.environments.rsc
    if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')

    // The module exports its middleware under another name.
    await expect(rsc.runner.import(entries.rsc)).rejects.toThrow(
      /Waypoint middleware module ".*viewer\.server\.ts" must export middleware as an array of functions\./,
    )
  } finally {
    await server.close()
  }
})

/** Decode the built RSC entry's reference through the generated SSR manifest. A reference-shaped value alone
 * cannot tell us whether React can find and execute the forwarded view in the production output. */
test('the production build resolves a view and runs middleware forwarded by another route', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const directory = await mkdtemp(join(artifacts, 'forwarded-'))

  try {
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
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

    const denied = await handle(
      new Request('https://example.test/forwarded/42', { headers: { 'x-waypoint-middleware-only': '1' } }),
    )
    expect(denied.status).toBe(403)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('development rediscovers routes at the configured root after edits, additions, renames and removals', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const app = await mkdtemp(join(artifacts, 'file-routes-'))
  const pages = join(app, 'app', 'pages')
  await mkdir(pages, { recursive: true })
  await writeFile(join(pages, 'index.tsx'), 'export default function Home() { return <h1>Home</h1> }')

  const server = await createServer({
    root: app,
    cacheDir: join(app, 'node_modules', '.vite'),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routesDir: './app/pages' })],
    server: { host: '127.0.0.1', port: 0 },
  })

  try {
    await server.listen()

    async function documentAt(path: string) {
      const origin = server.resolvedUrls?.local[0]
      if (!origin) throw new Error('Expected a listening Vite server')

      const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(3000) })

      return { status: response.status, heading: (await response.text()).match(/<h1>([^<]+)<\/h1>/)?.[1] }
    }

    const document = (path: string) => expect.poll(() => documentAt(path), { timeout: 10_000, interval: 100 })

    await document('/').toEqual({ status: 200, heading: 'Home' })

    const detail = join(pages, '[id]')
    await mkdir(detail)

    const page = join(detail, 'index.tsx')
    const companion = join(detail, 'title.server.ts')
    await writeFile(companion, "import os from 'node:os'; export const title = os.platform() && 'Server title'")
    await writeFile(
      page,
      `
      import { title } from './title.server'
      export function loader({ params }) { return { title: title + ' ' + params.id } }
      export default function Page({ data }) { return <h1>{data.title}</h1> }
    `,
    )
    await document('/example').toEqual({ status: 200, heading: 'Server title example' })

    const graph = server.environments.client
    const view = await graph.transformRequest(clientViewSpecifier('/app/pages/[id]/index.tsx'))

    expect(view?.code).toContain('Page')
    expect(view?.code).not.toMatch(/title\.server|function loader/)

    const source = await readFile(page, 'utf8')
    await writeFile(page, source.replace('data.title}', 'data.title.toUpperCase()}'))
    await document('/example').toEqual({ status: 200, heading: 'SERVER TITLE EXAMPLE' })

    // Keep the view edit in place. The watcher can coalesce rapid writes to the same file.
    await writeFile(companion, "export const title = 'Edited title'")
    await document('/example').toEqual({ status: 200, heading: 'EDITED TITLE EXAMPLE' })

    expect(server.environments.client).toBe(graph)

    // Keep watching after an invalid addition so correcting its name repairs the running app.
    const report = vi.spyOn(server.config.logger, 'error')
    const duplicate = join(detail, 'index.server.jsx')
    await writeFile(duplicate, 'export default function Other() { return <h1>Other</h1> }')
    await expect.poll(() => report.mock.calls.flat().join(' '), { timeout: 10_000 }).toContain('Duplicate index')

    // The invalid scan cannot publish this new route, but its loader still belongs on the server.
    await writeFile(
      join(detail, 'report.jsx'),
      `export function loader() { return { title: 'Report', marker: 'waypoint-loader-only' } }
       export default function Report({ data }) { return <h1>{data.title}</h1> }`,
    )
    const blocked = await fetch(new URL('/app/pages/[id]/report.jsx?raw', server.resolvedUrls!.local[0]!))
    expect(blocked.status).toBe(500)
    expect(await blocked.text()).not.toContain('waypoint-loader-only')

    await rename(duplicate, join(detail, 'other.server.jsx'))
    await document('/example/other').toEqual({ status: 200, heading: 'Other' })
    await document('/example/report').toEqual({ status: 200, heading: 'Report' })
    const recovered = await server.environments.client.transformRequest(
      clientViewSpecifier('/app/pages/[id]/report.jsx'),
    )
    expect(recovered?.code).toContain('Report')
    expect(recovered?.code).not.toContain('waypoint-loader-only')

    const renamed = join(detail, 'edit.tsx')
    await rename(page, renamed)
    await document('/example/edit').toEqual({ status: 200, heading: 'EDITED TITLE EXAMPLE' })
    await document('/example').toEqual({ status: 404, heading: 'Not Found' })

    await rm(renamed)
    await document('/example/edit').toEqual({ status: 404, heading: 'Not Found' })
    await document('/').toEqual({ status: 200, heading: 'Home' })
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}, 45_000)

test.each(['../pages', root, '', 'public/pages'])('diagnoses an invalid route directory %j', async (routesDir) => {
  await expect(resolveConfig({ root, configFile: false, plugins: [waypoint({ routesDir })] }, 'build')).rejects.toThrow(
    /routesDir/,
  )
})

test('development guards new route and component sources before discovery registers them', async () => {
  const app = await mkdtemp(join(root, '.component-boundary-'))
  const cards = join(app, 'ui', 'cards')
  const pages = join(app, 'ui', 'pages')
  await Promise.all([mkdir(cards, { recursive: true }), mkdir(pages, { recursive: true })])
  const server = await createServer({
    root: app,
    configFile: false,
    logLevel: 'silent',
    plugins: [waypoint({ componentsDir: 'ui/cards', routesDir: 'ui/pages' })],
    server: { middlewareMode: true, watch: null, hmr: false },
  })
  try {
    const source = 'export function loader() { return { label: "waypoint-loader-only" } }; export default () => null'
    await Promise.all([writeFile(join(cards, 'Private.tsx'), source), writeFile(join(pages, 'new.jsx'), source)])

    await expect(server.environments.client.transformRequest('/ui/cards/Private.tsx?raw')).rejects.toThrow(
      /Waiting for Waypoint to register managed component/,
    )
    await expect(server.environments.client.transformRequest('/ui/pages/new.jsx')).rejects.toThrow(/register.*route/i)
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('development rebinds an ordinary component when it gains or loses a loader', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })

  const app = await mkdtemp(join(artifacts, 'component-edits-'))
  const components = join(app, 'ui', 'cards')
  const routes = join(app, 'routes')
  await Promise.all([mkdir(components, { recursive: true }), mkdir(routes)])

  const file = join(components, 'Title.tsx')
  const ordinary = 'export default function Title() { return <h1>Ordinary</h1> }'

  await writeFile(file, ordinary)
  await writeFile(
    join(routes, 'index.tsx'),
    "import Title from '../ui/cards/Title'; export default function Page() { return <Title /> }",
  )

  const server = await createServer({
    root: app,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ componentsDir: 'ui/cards' })],
    server: { host: '127.0.0.1', port: 0 },
  })

  try {
    await server.listen()

    const heading = () =>
      expect.poll(
        async () => {
          const origin = server.resolvedUrls?.local[0]
          if (!origin) return

          const response = await fetch(origin, { signal: AbortSignal.timeout(4000) })

          return (await response.text()).match(/<h1>([^<]+)<\/h1>/)?.[1]
        },
        { timeout: 12_000, interval: 100 },
      )

    await heading().toBe('Ordinary')

    await writeFile(
      file,
      "export function loader() { return { title: 'Managed' } }; export default function Title({data}) { return <h1>{data.title}</h1> }",
    )

    await heading().toBe('Managed')

    await writeFile(file, ordinary)

    await heading().toBe('Ordinary')
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}, 45_000)

test('development lets the browser load a component only while it declares props', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })

  const app = await mkdtemp(join(artifacts, 'component-props-'))
  const components = join(app, 'components')
  const routes = join(app, 'routes')
  await Promise.all([mkdir(components), mkdir(routes)])

  const file = join(components, 'Title.tsx')
  const loaderOnly = `
    export function loader({ props }) { return { title: 'Loaded ' + props.name } }
    export default function Title({ loaderData }) { return <h1>{loaderData.title}</h1> }
  `
  const schema = "import * as v from 'valibot'\nexport const props = v.strictObject({ name: v.string() })\n"

  await writeFile(file, loaderOnly)
  await writeFile(
    join(routes, 'index.tsx'),
    'import Title from \'../components/Title\'; export default function Page() { return <Title name="page" /> }',
  )

  const server = await createServer({
    root: app,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint()],
    server: { host: '127.0.0.1', port: 0 },
  })

  try {
    await server.listen()

    /** Ask for the component the way the browser does, and read the title it loaded, if any. */
    const componentRequest = () =>
      expect.poll(
        async () => {
          const origin = server.resolvedUrls?.local[0]
          if (!origin) return

          const response = await fetch(origin, {
            headers: {
              Accept: 'text/x-component',
              'Sec-Fetch-Site': 'same-origin',
              'X-Waypoint-Component': encodeURIComponent('components/Title.tsx'),
              'X-Waypoint-Component-Props': encodeURIComponent('{"name":"browser"}'),
            },
            signal: AbortSignal.timeout(4000),
          })
          const body = await response.text()

          return { status: response.status, title: body.match(/Loaded browser/)?.[0] }
        },
        { timeout: 12_000, interval: 100 },
      )

    await componentRequest().toEqual({ status: 404, title: undefined })

    await writeFile(file, schema + loaderOnly)
    await componentRequest().toEqual({ status: 200, title: 'Loaded browser' })

    await writeFile(file, loaderOnly)
    await componentRequest().toEqual({ status: 404, title: undefined })
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}, 45_000)
