import type { InlineConfig, ViteDevServer } from 'vite'

import { appendFile, mkdir, mkdtemp, readFile, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBuilder, createLogger, createServer, preview, resolveConfig } from 'vite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import * as entries from '../src/application-entries'
import * as declarations from '../src/declaration-file'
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

  async function edit(change: () => Promise<void>) {
    const previous = server.config
    await change()
    await expect.poll(() => server.config !== previous, { timeout: 10_000 }).toBe(true)
    await watched(server, 'index.tsx')
    await typegen('check', config())
  }

  await watched(server, 'cards')
  await edit(() => writeFile(card, managed))
  expect(await read()).toContain("declare module './ui/cards/Card.tsx'")
  await watched(server, 'Card.tsx')
  await edit(() => rename(card, renamed))
  expect(await read()).toContain("declare module './ui/Product.tsx'")
  await watched(server, 'Product.tsx')
  await edit(() => rm(renamed))
  expect(await read()).not.toContain('namespace Component')
  expect(generate).toHaveBeenCalledTimes(3)
}, 35_000)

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

    const scans = vi.spyOn(entries, 'generateEntries')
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
