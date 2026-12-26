import type { InlineConfig, ViteDevServer } from 'vite'

import { appendFile, mkdir, mkdtemp, readFile, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createBuilder,
  createLogger,
  createServer,
  isRunnableDevEnvironment,
  normalizePath,
  preview,
  resolveConfig,
} from 'vite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import * as application from '../src/application-entries'
import * as declarations from '../src/declaration-file'
import * as routeConfig from '../src/route-config'
import { typegen } from '../src/typegen'
import { sourceAliases } from './source-aliases'

let root: string
let output: string
const servers: ViteDevServer[] = []

beforeEach(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  root = await mkdtemp(join(artifacts, 'dev-typegen-'))
  output = join(root, 'waypoint.d.ts')
  await mkdir(join(root, 'routes'))
  await writeFile(join(root, 'routes/index.tsx'), 'export default () => null')
})

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()))
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

function config(): InlineConfig {
  return {
    root,
    cacheDir: 'node_modules/.vite',
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: waypoint({ componentsDir: 'ui' }),
    server: { middlewareMode: true, ws: false },
  }
}

async function start(options = config()) {
  const server = await createServer(options)
  servers.push(server)
  return server
}

function watched(server: ViteDevServer, file: string) {
  return expect.poll(() => Object.values(server.watcher.getWatched()).flat(), { timeout: 5000 }).toContain(file)
}

async function editBindings(server: ViteDevServer, change: () => Promise<void>) {
  const previous = server.config
  await change()
  await expect.poll(() => server.config !== previous, { timeout: 10_000 }).toBe(true)
  await watched(server, 'index.tsx')
  await typegen('check', config())
}

const read = () => readFile(output, 'utf8')
const managed = 'export function select() { return {} }\nexport default () => <h1>Card</h1>'

test('generates once on startup, keeps current files and repairs stale ones even without a watcher', async () => {
  const options: InlineConfig = { ...config(), server: { middlewareMode: true, watch: null, ws: false } }
  const generate = vi.spyOn(declarations, 'writeDeclarations')
  const server = await start(options)
  expect(generate).toHaveBeenCalledOnce()
  await typegen('check', config())

  const original = await read()
  await utimes(output, 1, 1)
  await server.restart()
  expect((await stat(output)).mtimeMs).toBe(1000)

  await writeFile(output, original + 'stale')
  await server.restart()
  expect(await read()).toBe(original)
  expect(generate).toHaveBeenCalledTimes(3)
})

test('config resolution, --check, building and previewing a production app leave a missing file alone', async () => {
  await resolveConfig(config(), 'serve')
  await expect(typegen('check', config())).rejects.toThrow(/missing/)
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })

  const builder = await createBuilder(config())
  await builder.buildApp()
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })

  const server = await preview({ ...config(), preview: { host: '127.0.0.1', port: 0 } })
  try {
    await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    await server.close()
  }
}, 30_000)

test('leaves an unrelated file intact and retries when the developer moves it aside', async () => {
  const logger = createLogger('silent')
  const error = vi.spyOn(logger, 'error')
  const custom = 'declare const userAuthored: string'
  await writeFile(output, custom)
  const server = await start({ ...config(), customLogger: logger })
  await watched(server, 'waypoint.d.ts')
  expect(await read()).toBe(custom)
  expect(error.mock.calls.flat().join(' ')).toMatch(/waypoint.d.ts.*generation header/)
  const initial = server.config

  await rename(output, join(root, 'custom.d.ts'))
  await expect.poll(read, { timeout: 5000 }).toContain("declare module './routes/index.tsx'")
  expect(server.config).toBe(initial)
})

test('updates managed component declarations together with the replacement graphs', async () => {
  const cards = join(root, 'ui/cards')
  await mkdir(cards, { recursive: true })
  const server = await start()
  const generate = vi.spyOn(declarations, 'writeDeclarations')
  const card = join(cards, 'Card.tsx')
  const renamed = join(root, 'ui/Product.tsx')

  await watched(server, 'cards')
  await editBindings(server, () => writeFile(card, managed))
  expect(await read()).toContain("declare module './ui/cards/Card.tsx'")
  await watched(server, 'Card.tsx')
  await editBindings(server, () => rename(card, renamed))
  expect(await read()).toContain("declare module './ui/Product.tsx'")
  await watched(server, 'Product.tsx')
  await editBindings(server, () => rm(renamed))
  expect(await read()).not.toContain('namespace Component')
  expect(generate).toHaveBeenCalledTimes(3)
}, 35_000)

test('adding, renaming and removing file-based API routes updates the graphs and declarations', async () => {
  const server = await start()
  const feed = join(root, 'routes/feed.api.ts')
  const renamed = join(root, 'routes/posts.api.ts')
  await watched(server, 'index.tsx')
  const before = await read()

  await editBindings(server, () => writeFile(feed, 'export const loader = () => []'))
  await watched(server, 'feed.api.ts')
  expect(await read()).toContain("declare module './routes/feed.api.ts'")
  await expect(server.environments.client.transformRequest('/routes/feed.api.ts')).rejects.toThrow(/Server-only API/)

  await editBindings(server, () => rename(feed, renamed))
  await watched(server, 'posts.api.ts')
  expect(await read()).toContain("declare module './routes/posts.api.ts'")
  await editBindings(server, () => rm(renamed))
  expect(await read()).toBe(before)
}, 35_000)

test('changing an explicit route between a page and an API also changes its client boundary', async () => {
  const file = join(root, 'routes/index.tsx')
  const loader = 'export function loader() { return { title: "Projects" } }'
  const page = `${loader}\nexport default () => null`
  await writeFile(file, page)
  await writeFile(
    join(root, 'routes.ts'),
    `
    import { defineRoutes, index } from '@reduxjs/waypoint'
    export const routes = defineRoutes([index('./routes/index.tsx')])
  `,
  )
  const server = await start()
  const client = () => server.environments.client.transformRequest('/routes/index.tsx')
  await watched(server, 'index.tsx')
  const before = await read()
  expect((await client())?.code).toContain('default')

  await editBindings(server, () => writeFile(file, loader))
  expect(await read()).not.toContain('W.RouteProps')
  await expect(client()).rejects.toThrow(/Server-only API/)

  const rsc = server.environments.rsc
  if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')
  const { default: handle } = await rsc.runner.import<{ default(request: Request): Promise<Response> }>(
    application.entries.rsc,
  )
  const response = await handle(new Request('http://localhost/'))
  expect(await response.json()).toEqual({ title: 'Projects' })

  await editBindings(server, () => writeFile(file, page))
  expect(await read()).toBe(before)
  expect((await client())?.code).toContain('default')
}, 25_000)

test('switches Inputs re-exports in a loaded component without restarting or reloading the page', async () => {
  const card = join(root, 'ui/Card.tsx')
  await mkdir(join(root, 'ui'))
  await writeFile(card, managed)
  await writeFile(join(root, 'shared.ts'), 'export type Inputs = { id: string }')
  const server = await start()
  const { config: initial, environments } = server
  await watched(server, 'Card.tsx')
  await environments.client.transformRequest('/ui/Card.tsx')
  const send = vi.spyOn(environments.client.hot, 'send')
  const original = await read()

  async function replace(source: string) {
    // Publish a complete module so a truncated file cannot temporarily drop its runtime exports.
    const temporary = join(root, 'edit.tmp')
    await writeFile(temporary, source)
    await rename(temporary, card)
  }

  await replace(`${managed}\nexport type { Inputs } from '../shared'`)
  await expect.poll(read, { timeout: 5000 }).toContain("W.ReexportedInputs<import('./ui/Card.tsx').Inputs>")
  await replace(`export interface Inputs { id: string }\n${managed}`)
  await expect.poll(read, { timeout: 5000 }).toBe(original)
  expect(server.config).toBe(initial)

  const reload = expect.objectContaining({ type: 'full-reload' })
  expect(send).not.toHaveBeenCalledWith(reload)

  await replace(`${managed.replace('Card', 'Title')}\nexport type { Inputs } from '../shared'`)
  await expect.poll(() => send.mock.calls.flat(), { timeout: 5000 }).toContainEqual(reload)
  await expect.poll(read, { timeout: 5000 }).toContain('W.ReexportedInputs')
})

test('keeps concurrent applications independent and uses the CLI spelling of symlinked paths', async () => {
  async function application(name: string, preserveSymlinks: boolean) {
    const app = join(root, name)
    const pages = join(app, 'pages')
    await mkdir(pages, { recursive: true })
    await symlink(pages, join(app, 'routes'), 'junction')
    await writeFile(join(pages, 'index.tsx'), `export const routeId = '${name}'`)

    const options = { ...config(), root: app, resolve: { preserveSymlinks } }
    await start(options)
    await typegen('check', { ...options, plugins: waypoint() })
    return readFile(join(app, 'waypoint.d.ts'), 'utf8')
  }

  const [first, second] = await Promise.all([application('first', true), application('second', false)])
  expect(first).toContain("first: typeof import('./routes/index.tsx')")
  expect(second).toContain("second: typeof import('./pages/index.tsx')")
})

test('a slow write cannot overwrite the declarations for a later Inputs edit', async () => {
  await mkdir(join(root, 'ui'))
  const card = join(root, 'ui/Card.tsx')
  const summary = join(root, 'ui/Summary.tsx')
  await writeFile(card, managed)
  await writeFile(summary, managed)
  await writeFile(join(root, 'shared.ts'), 'export type Inputs = { id: string }')

  const server = await start()
  await watched(server, 'Card.tsx')
  await watched(server, 'Summary.tsx')
  const initial = server.config
  const write = declarations.writeDeclarations
  const pending = deferred<void>()
  const publish = vi.spyOn(declarations, 'writeDeclarations').mockImplementationOnce(async (root, source) => {
    await pending.promise
    await write(root, source)
  })

  const reexport = "\nexport type { Inputs } from '../shared'"
  try {
    await appendFile(card, reexport)
    await expect.poll(() => publish.mock.calls.length, { timeout: 5000 }).toBe(1)

    const scans = vi.spyOn(application, 'generateEntries')
    await appendFile(summary, reexport)
    await expect.poll(() => scans.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(0)
  } finally {
    pending.resolve()
  }

  await expect.poll(read, { timeout: 5000 }).toContain("W.ReexportedInputs<import('./ui/Summary.tsx').Inputs>")
  await typegen('check', config())
  expect(publish).toHaveBeenCalledTimes(2)
  expect(server.config).toBe(initial)
})

test.each([
  ['routes.ts', 'delivered'],
  ['page.ts', 'delivered'],
  ['routes.ts', 'coalesced'],
  ['page.ts', 'coalesced'],
] as const)(
  'picks up edits to %s during a restart with the final event %s',
  async (input, delivery) => {
    for (const page of ['one', 'two', 'three']) {
      await writeFile(join(root, page + '.tsx'), `export default () => <h1>${page}</h1>`)
    }

    const routes = join(root, 'routes.ts')
    const dependency = join(root, 'page.ts')
    const manifest = `
      import { defineRoutes, index } from '@reduxjs/waypoint'
      export const routes = defineRoutes([index('./' + page + '.tsx')])
    `

    await writeFile(routes, `const page = 'one'\n${manifest}`)
    await writeFile(dependency, "export const page = 'two'")

    const server = await start({ ...config(), server: { host: '127.0.0.1', port: 0 } })
    await server.listen()
    await watched(server, 'routes.ts')
    await watched(server, 'page.ts')

    const { watcher, httpServer } = server

    // Hold the replacement after Vite has evaluated the intermediate manifest but before
    // it can install its own watcher.
    const release = deferred<void>()
    const load = routeConfig.loadRouteConfig
    const replacements: string[] = []

    const loading = vi.spyOn(routeConfig, 'loadRouteConfig').mockImplementation(async (config, file) => {
      const result = await load(config, file)
      if (config === server.config) return result

      replacements.push(result.routes[0]!.file)
      if (replacements.length === 1) await release.promise
      return result
    })

    const observed: string[] = []
    const file = join(root, input)

    try {
      // In the import case, only the replacement knows page.ts is an input to discovery.
      const select = input === 'routes.ts' ? "const page = 'two'" : "import { page } from './page'"
      await writeFile(routes, `${select}\n${manifest}`)
      await expect.poll(() => replacements, { timeout: 10_000 }).toEqual(['./two.tsx'])

      // Simulate a coalesced save without racing the watcher's throttling window.
      if (delivery === 'coalesced') watcher.unwatch(file)
      watcher.on('all', (_, path) => observed.push(normalizePath(path)))

      const source = input === 'routes.ts' ? `const page = 'three'\n${manifest}` : "export const page = 'three'"
      await writeFile(file, source)
      if (delivery === 'delivered') {
        await expect.poll(() => observed, { timeout: 5000 }).toContain(normalizePath(file))
      }
    } finally {
      release.resolve()
    }

    await expect
      .poll(
        async () => {
          if (server.httpServer === httpServer || !server.httpServer?.listening) return
          const response = await fetch(server.resolvedUrls!.local[0]!, { signal: AbortSignal.timeout(5000) })
          return (await response.text()).match(/<h1>([^<]+)<\/h1>/)?.[1]
        },
        { timeout: 15_000 },
      )
      .toBe('three')

    if (delivery === 'coalesced') expect(observed).not.toContain(normalizePath(file))
    expect((await read()).match(/declare module '.+?'/g)).toEqual(["declare module './three.tsx'"])
    expect(replacements).toEqual(['./two.tsx', './three.tsx'])

    loading.mockRestore()
    await typegen('check', config())
  },
  40_000,
)

test('coalesces edits on the original watcher when a replacement fails', async () => {
  const file = join(root, 'routes/index.tsx')
  const release = deferred<void>()
  const options = config()
  let attempts = 0

  const server = await start({
    ...options,
    plugins: [
      options.plugins,
      {
        name: 'test-failed-restart',
        async configResolved() {
          attempts++
          if (attempts === 2) {
            await release.promise
            throw new Error('Failed to resolve the replacement')
          }
        },
      },
    ],
  })
  await watched(server, 'index.tsx')

  const { config: initial, watcher } = server
  const original = await read()

  try {
    await appendFile(file, "\nexport const routeId = 'intermediate'")
    await expect.poll(() => attempts, { timeout: 5000 }).toBe(2)

    const observed: string[] = []
    watcher.on('add', (path) => observed.push(normalizePath(path)))

    const added = join(root, 'routes/final.tsx')
    const moved = join(root, 'routes/home.tsx')
    await rename(file, moved)
    await writeFile(added, "export const routeId = 'final'\nexport default () => null")
    await expect
      .poll(() => observed, { timeout: 5000 })
      .toEqual(expect.arrayContaining([normalizePath(moved), normalizePath(added)]))
    expect(await read()).toBe(original)
  } finally {
    release.resolve()
  }

  await expect.poll(() => server.config !== initial, { timeout: 10_000 }).toBe(true)
  expect(await read()).toContain("final: typeof import('./routes/final.tsx')")
  expect(await read()).toContain("intermediate: typeof import('./routes/home.tsx')")
  await typegen('check', config())
  expect(attempts).toBe(3)
}, 30_000)
