import type { ServerResponse } from 'node:http'
import type { Connect, InlineConfig } from 'vite'

import { once } from 'node:events'
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { setImmediate } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder, createServer, preview } from 'vite'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { cloudflare } from '../../waypoint-cloudflare/src'
import { createWaypointServer } from '../../waypoint-server/src'
import { defineRoutes, index } from '../../waypoint/src'
import { actionIdentity } from '../../waypoint/src/actions/protocol'
import { actionOwnerId } from '../../waypoint/src/server/actions'
import { deferred } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

let root: string
let config: InlineConfig

beforeEach(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  root = await mkdtemp(join(artifacts, 'server-entry-'))
  onTestFinished(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))

  await mkdir(join(root, 'routes'))
  await writeFile(join(root, 'routes/index.tsx'), 'export default () => null')
  config = {
    root,
    cacheDir: 'node_modules/.vite',
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: waypoint(),
    server: { host: '127.0.0.1', port: 0 },
  }
})

async function build() {
  const builder = await createBuilder(config)
  await builder.buildApp()
  return import(pathToFileURL(join(root, 'dist/server.mjs')).href)
}

test('builds server.js without running startup or including the server graph in client code or maps', async () => {
  await writeFile(join(root, 'server.js'), "export * from './monitor.server.js'")
  await writeFile(
    join(root, 'monitor.server.js'),
    `
    export function startup() { throw new Error('waypoint-startup-only') }
    export const privateState = {}
  `,
  )
  config.environments = { client: { build: { sourcemap: true } } }

  const bundle = await build()
  expect(Object.keys(bundle).sort()).toEqual(['default', 'startup'])
  expect(bundle.startup).toThrow('waypoint-startup-only')
  await expect(preview(config)).rejects.toThrow(/preview.*startup.*waypoint-server/)
  const response = await bundle.default(new Request('https://example.test/'))
  expect(response.status).toBe(200)
  await response.text()

  const client = join(root, 'dist/client')
  for (const file of await readdir(client, { recursive: true })) {
    if (/\.js(\.map)?$/.test(file)) {
      expect(await readFile(join(client, file), 'utf8')).not.toMatch(/waypoint-startup-only|monitor\.server\.js/)
    }
  }
}, 30_000)

test('rejects browser, SSR and asset imports of a configured server entry', async () => {
  await writeFile(join(root, 'custom.ts'), 'export function startup() {}')
  config.plugins = waypoint({ server: './custom.ts' })
  const server = await createServer(config)
  onTestFinished(() => server.close())

  for (const environment of [server.environments.client, server.environments.ssr!]) {
    await expect(environment.transformRequest('/custom.ts')).rejects.toThrow(/server entry.*custom.ts/)
    await expect(environment.transformRequest('/custom.ts?raw')).rejects.toThrow(/server entry.*custom.ts/)
  }
  await expect(server.environments.rsc!.transformRequest('/custom.ts?url')).rejects.toThrow(/server entry.*custom.ts/)
})

const routes = defineRoutes([index('./routes/index.tsx')])

async function monitor() {
  config.plugins = waypoint({ routes })
  const log = join(root, 'events.txt')
  await writeFile(log, '')
  await writeFile(join(root, 'version.ts'), "export const version = 'one'")
  await writeFile(
    join(root, 'monitor.server.ts'),
    `
    import { appendFileSync } from 'node:fs'
    import { setTimeout } from 'node:timers/promises'
    import { version } from './version'

    const record = name => appendFileSync(${JSON.stringify(log)}, name + ':' + version + ' ')
    export const monitor = { value: 'uninitialized' }

    export async function startup({ signal, server }) {
      record('start')
      signal.addEventListener('abort', () => record('abort'))
      await setTimeout(20)
      monitor.value = version
      record('ready')
      return async () => {
        await setTimeout(20)
        record('cleanup')
      }
    }
  `,
  )
  await writeFile(join(root, 'server.ts'), "export { startup } from './monitor.server'")
  await writeFile(
    join(root, 'middleware.server.ts'),
    `
    import { monitor } from './monitor.server'

    export const middleware = [async ({ request }, next) => {
      if (new URL(request.url).pathname === '/echo') return new Response(request.body)
      const response = await next()
      response.headers.set('X-Monitor', monitor.value)
    }]
  `,
  )
  await writeFile(
    join(root, 'routes/index.tsx'),
    `
    import { action } from '@reduxjs/waypoint'
    import { monitor } from '../monitor.server'

    export function loader() { return { value: monitor.value } }
    export const actions = { read: action({ handler: () => ({ value: monitor.value }) }) }
    export default function Home({ data }) { return <main><h1>{data.value}</h1></main> }
  `,
  )
  return () => readFile(log, 'utf8')
}

async function checkMonitor(origin: string, value: string) {
  const response = await fetch(origin)
  expect(response.headers.get('X-Monitor')).toBe(value)
  expect(await response.text()).toContain(`<h1>${value}</h1>`)

  const action = await fetch(origin, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'X-Waypoint-Action': actionIdentity(await actionOwnerId(routes, routes[0]!), 'read'),
    },
  })
  expect(action.status).toBe(200)
  expect(await action.json()).toMatchObject({ data: { value } })
}

async function serveBuild(check: (origin: string) => Promise<void>) {
  const server = await createWaypointServer(root)
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')
    await check(`http://127.0.0.1:${address.port}`)
  } finally {
    await server[Symbol.asyncDispose]()
  }
}

test('built middleware, loaders and actions share the resources initialized before listen', async () => {
  const events = await monitor()
  await build()
  expect(await events()).toBe('')

  await serveBuild(async (origin) => {
    expect(await events()).toBe('start:one ready:one ')
    await checkMonitor(origin, 'one')
  })
  expect(await events()).toBe('start:one ready:one abort:one cleanup:one ')
}, 30_000)

async function openStream(origin: string) {
  const upload = request(origin + '/echo', { method: 'POST', signal: AbortSignal.timeout(15_000) })
  const receiving = once(upload, 'response')
  upload.write('before')
  const [response] = await receiving
  return { upload, body: text(response) }
}

test('development aborts on shutdown and lets a streaming response finish before cleanup', async () => {
  const events = await monitor()
  const server = await createServer(config)
  try {
    await server.listen()
    const { upload, body } = await openStream(new URL(server.resolvedUrls!.local[0]!).origin)
    const closing = server.close()
    expect(await events()).toBe('start:one ready:one abort:one ')
    upload.end(' and after')
    expect(await body).toBe('before and after')
    await closing
    expect(await events()).toBe('start:one ready:one abort:one cleanup:one ')
  } finally {
    await server.close()
  }
}, 30_000)

test.each(['shutdown', 'reload'])(
  'development waits for disconnected handlers during %s',
  async (operation) => {
    const file = join(root, 'server.ts')
    const source = `
      import { once } from 'node:events'

      let http
      export function startup({ server, signal }) {
        http = server
        http.emit('step', 'startup')
        signal.addEventListener('abort', () => http.emit('step', 'abort'))
        return () => { http.emit('step', 'cleanup') }
      }

      export async function fetch(request) {
        request.signal.addEventListener('abort', () => http.emit('step', 'disconnect'))
        http.emit('step', 'handling')
        await once(http, 'resume')
        http.emit('step', 'finished')
        return new Response('done')
      }
    `
    await writeFile(file, source)

    const server = await createServer(config)
    const http = server.httpServer!
    const steps: string[] = []
    http.on('step', (step: string) => steps.push(step))
    const waitFor = (step: string) => expect.poll(() => steps, { timeout: 8000 }).toContain(step)

    try {
      await server.listen()
      const client = new AbortController()
      const response = fetch(server.resolvedUrls!.local[0]!, { signal: client.signal })
      await waitFor('handling')
      client.abort()
      await expect(response).rejects.toMatchObject({ name: 'AbortError' })
      await waitFor('disconnect')

      const changing = operation === 'shutdown' ? server.close() : writeFile(file, source + '\n')
      await waitFor('abort')
      // Let the close and abort continuations run while the handler still owns the resource.
      await setImmediate()
      http.emit('resume')
      await changing

      const expected = ['startup', 'handling', 'disconnect', 'abort', 'finished', 'cleanup']
      if (operation === 'reload') expected.push('startup')
      await expect.poll(() => steps, { timeout: 8000 }).toHaveLength(expected.length)
      expect([...steps]).toEqual(expected)
    } finally {
      http.emit('resume')
      await server.close()
    }
  },
  30_000,
)

test('development forwards a rejected handler to Vite and drains the error response', async () => {
  const events = await monitor()
  await appendFile(join(root, 'server.ts'), "\nexport async function fetch() { throw new Error('failed') }")
  const writing = deferred<ServerResponse>()
  const respond: Connect.ErrorHandleFunction = (error: Error, _request, response, _next) => {
    response.writeHead(503).write(error.message)
    writing.resolve(response)
  }
  config.plugins = [
    config.plugins,
    {
      name: 'test-error-response',
      configureServer(server) {
        return () => {
          server.middlewares.use(respond)
        }
      },
    },
  ]

  const server = await createServer(config)
  try {
    await server.listen()
    const response = await fetch(server.resolvedUrls!.local[0]!)
    expect(response.status).toBe(503)

    const outgoing = await writing.promise
    const closing = server.close()
    try {
      await setImmediate()
      expect(await events()).toBe('start:one ready:one abort:one ')
    } finally {
      outgoing.end(' gracefully')
    }

    expect(await response.text()).toBe('failed gracefully')
    await closing
    expect(await events()).toBe('start:one ready:one abort:one cleanup:one ')
  } finally {
    await server.close()
  }
}, 30_000)

test('development serializes dependency edits, entry edits and full restarts without waiting for traffic', async () => {
  const events = await monitor()
  const server = await createServer(config)
  const origin = () => new URL(server.resolvedUrls!.local[0]!).origin
  const first = 'start:one ready:one '
  const second = first + 'abort:one cleanup:one start:two ready:two '
  const restart = 'abort:two cleanup:two start:two ready:two '

  try {
    await server.listen()
    expect(await events()).toBe(first)

    await writeFile(join(root, 'version.ts'), "export const version = 'two'")
    await expect.poll(events, { timeout: 8000 }).toBe(second)
    await checkMonitor(origin(), 'two')

    const page = join(root, 'routes/index.tsx')
    await writeFile(page, (await readFile(page, 'utf8')).replace('<main>', '<main><p>Edited</p>'))
    await expect.poll(async () => (await fetch(origin())).text(), { timeout: 8000 }).toContain('<p>Edited</p>')
    await checkMonitor(origin(), 'two')
    expect(await events()).toBe(second)

    const { upload, body } = await openStream(origin())

    await writeFile(join(root, 'server.ts'), "export * from './monitor.server'")
    await expect.poll(events, { timeout: 8000 }).toBe(second + 'abort:two ')
    const nextRequest = checkMonitor(origin(), 'two')
    upload.end(' and after')
    expect(await body).toBe('before and after')
    await nextRequest
    await expect.poll(events, { timeout: 8000 }).toBe(second + restart)
    await checkMonitor(origin(), 'two')

    await server.restart()
    expect(await events()).toBe(second + restart + restart)
    await checkMonitor(origin(), 'two')
  } finally {
    await server.close()
  }
  expect(await events()).toBe(second + restart + restart + 'abort:two cleanup:two ')
}, 45_000)

test('an edit during import skips the superseded startup and runs the latest version', async () => {
  const steps: string[] = []
  const resume = deferred<void>()
  vi.stubGlobal('reloadTest', { steps, resume: resume.promise })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })

  const file = join(root, 'server.ts')
  const source = `
    import { once } from 'node:events'
    import { version } from './version'

    const { steps, resume } = globalThis.reloadTest
    if (version === 'two') {
      steps.push('importing two')
      await resume
    }

    export async function startup({ signal }) {
      steps.push('start ' + version)
      if (version === 'two') await once(signal, 'abort')
      return () => { steps.push('cleanup ' + version) }
    }
  `
  await writeFile(file, source)
  await writeFile(join(root, 'version.ts'), "export const version = 'one'")

  const server = await createServer(config)
  try {
    await server.listen()
    await writeFile(join(root, 'version.ts'), "export const version = 'two'")
    await expect.poll(() => steps, { timeout: 8000 }).toContain('importing two')

    // plugin-rsc sends this update just before Waypoint queues the replacement.
    const send = vi.spyOn(server.environments.client.hot, 'send')
    await writeFile(file, source.replace("import { version } from './version'", "const version = 'three'"))
    await expect
      .poll(() => send.mock.calls.flat(), { timeout: 8000 })
      .toContainEqual(expect.objectContaining({ type: 'custom', event: 'rsc:update' }))
    await setImmediate()
    resume.resolve()

    await expect.poll(() => steps, { timeout: 8000 }).toHaveLength(4)
    expect([...steps]).toEqual(['start one', 'cleanup one', 'importing two', 'start three'])
  } finally {
    resume.resolve()
    await server.close()
  }

  expect(steps).toEqual(['start one', 'cleanup one', 'importing two', 'start three', 'cleanup three'])
}, 30_000)

test('development fails startup before accepting connections', async () => {
  await writeFile(join(root, 'server.ts'), "export async function startup() { throw new Error('monitor failed') }")
  const server = await createServer(config)
  try {
    await expect(server.listen()).rejects.toThrow('monitor failed')
    expect(server.httpServer?.listening).toBe(false)
  } finally {
    await server.close()
  }
}, 15_000)

async function customRequests() {
  await mkdir(join(root, 'public'))
  await writeFile(join(root, 'public/logo.txt'), 'asset')
  await writeFile(
    join(root, 'server.ts'),
    `
    export function fetch(request, waypoint) {
      const url = new URL(request.url)
      if (url.pathname === '/logo.txt') return new Response('hook')
      if (url.searchParams.has('direct')) {
        return new Response(request.body, { status: 201, headers: { 'X-Direct': request.method } })
      }

      if (url.pathname === '/alias') {
        url.pathname = '/items'
        const forwarded = new Request(url, request)
        forwarded.headers.set('X-Rewritten', 'yes')
        return waypoint(forwarded)
      }
      return waypoint(request)
    }
  `,
  )
  await writeFile(
    join(root, 'middleware.server.ts'),
    `
    export const middleware = [async (_, next) => {
      const response = await next()
      response.headers.set('X-Application', 'yes')
    }]
  `,
  )
  await writeFile(
    join(root, 'routes/items.api.ts'),
    `
    export const middleware = [async (_, next) => {
      const response = await next()
      response.headers.set('X-Route', 'yes')
    }]

    export function loader({ request }) {
      return { url: request.url, rewritten: request.headers.get('X-Rewritten') }
    }
  `,
  )
}

async function checkRequests(origin: string, handle: (request: Request) => Promise<Response> = fetch) {
  const direct = await handle(new Request(origin + '/items?direct', { method: 'POST', body: 'echo' }))
  expect(direct.status).toBe(201)
  expect(direct.headers.get('X-Direct')).toBe('POST')
  expect(direct.headers.has('X-Application')).toBe(false)
  expect(direct.headers.has('X-Route')).toBe(false)
  expect(await direct.text()).toBe('echo')

  for (const path of ['/items', '/alias']) {
    const response = await handle(new Request(origin + path + '?q=42'))
    expect(response.headers.get('X-Application')).toBe('yes')
    expect(response.headers.get('X-Route')).toBe('yes')
    expect(await response.json()).toEqual({
      url: origin + '/items?q=42',
      rewritten: path === '/items' ? null : 'yes',
    })
  }
}

test('Vite serves assets before fetch and delegates only the requests the app passes on', async () => {
  await customRequests()
  const server = await createServer(config)
  try {
    await server.listen()
    const origin = new URL(server.resolvedUrls!.local[0]!).origin
    expect(await (await fetch(origin + '/logo.txt')).text()).toBe('asset')
    await checkRequests(origin)
  } finally {
    await server.close()
  }
}, 30_000)

test('Node serves client assets first while a custom host controls what reaches the built Fetch handler', async () => {
  await customRequests()
  const bundle = await build()
  expect(await (await bundle.default(new Request('https://example.test/logo.txt'))).text()).toBe('hook')
  await checkRequests('https://example.test', bundle.default)

  await serveBuild(async (origin) => {
    expect(await (await fetch(origin + '/logo.txt')).text()).toBe('asset')
    await checkRequests(origin)
  })
}, 30_000)

test('the packaged Cloudflare Worker runs fetch for application requests', async () => {
  await customRequests()
  config.plugins = [waypoint(), cloudflare({ name: 'server-test' })]
  await build()
  const worker = join(root, 'dist/.cloudflare/output/v1/workers/default/bundle/worker.mjs')
  const { default: handler } = await import(pathToFileURL(worker).href)
  await checkRequests('https://example.test', handler.fetch)
}, 30_000)

test('the generated Worker only exposes the configured Durable Objects from the server entry', async () => {
  await writeFile(join(root, 'counter.ts'), 'export class Counter {}')
  await writeFile(
    join(root, 'host.ts'),
    `
    export { Counter as Visits } from './counter'
    export class Room {}
    export const helper = 'private'
    export const fetch = request => new Response(request.url)
  `,
  )
  config.plugins = [
    waypoint({ server: 'host.ts' }),
    cloudflare({
      name: 'server-test',
      exports: {
        Visits: { type: 'durable-object', storage: 'sqlite' },
        Room: { type: 'durable-object', storage: 'sqlite' },
        OldName: { type: 'durable-object', state: 'renamed', renamedTo: 'Visits' },
      },
    }),
  ]

  const portable = await build()
  expect(Object.keys(portable)).toEqual(['default'])

  const directory = join(root, 'dist/.cloudflare/output/v1/workers/default/bundle')
  const worker = await import(pathToFileURL(join(directory, 'worker.mjs')).href)
  const server = await import(pathToFileURL(join(directory, 'rsc/index.js')).href)
  expect(Object.keys(worker).sort()).toEqual(['Room', 'Visits', 'default'])
  expect(worker.Visits).toBe(server.Visits)
  expect(worker.Room).toBe(server.Room)

  const request = new Request('https://example.test/')
  expect(await (await worker.default.fetch(request)).text()).toBe(request.url)
}, 30_000)

test('reports a missing Durable Object without evaluating the application', async () => {
  await writeFile(join(root, 'server.ts'), "throw new Error('executed'); export class Other {}")
  config.plugins = [
    waypoint(),
    cloudflare({ name: 'server-test', exports: { Visits: { type: 'durable-object', storage: 'sqlite' } } }),
  ]
  await expect(build()).rejects.toThrow(/Missing Durable Object "Visits".*server entry/)
}, 30_000)

test('a standalone build can skip the Worker entry and all of its imports', async () => {
  await writeFile(join(root, 'server.ts'), "export { DurableObject } from 'cloudflare:workers'")
  config.plugins = waypoint({ server: false })
  const portable = await build()
  const response = await portable.default(new Request('https://example.test/'))
  expect(response.status).toBe(200)
  await response.text()
}, 30_000)

test('the local Worker picks up handler and Durable Object edits without restarting Vite', async () => {
  vi.stubEnv('CLOUDFLARE_CF_FETCH_ENABLED', 'false')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })

  const handler = (version: string) => `
    import { exports as ctx } from 'cloudflare:workers'
    export { Counter } from './counter'
    export function fetch(request, waypoint) {
      const path = new URL(request.url).pathname
      if (path === '/version') return new Response('${version}')
      if (path === '/count') return ctx.Counter.getByName('visits').fetch(request)
      return waypoint(request)
    }
  `

  const counter = (version: string) => `
    import { DurableObject } from 'cloudflare:workers'
    export class Counter extends DurableObject {
      fetch() { return new Response('${version}') }
    }
  `

  const entry = join(root, 'server.ts')
  const room = join(root, 'counter.ts')
  await writeFile(join(root, 'routes/index.tsx'), "export default () => 'Local Waypoint page'")
  await writeFile(entry, handler('first'))
  await writeFile(room, counter('one'))

  config.plugins = [
    waypoint(),
    cloudflare({ name: 'server-test', exports: { Counter: { type: 'durable-object', storage: 'sqlite' } } }),
  ]
  const server = await createServer(config)
  try {
    await server.listen()
    const environment = server.environments.rsc
    const url = new URL(server.resolvedUrls!.local[0]!)
    const read = async (path: string) => (await fetch(new URL(path, url))).text()
    expect(await read('/version')).toBe('first')
    expect(await read('/count')).toBe('one')
    expect(await read('/')).toContain('Local Waypoint page')

    await writeFile(entry, handler('second'))
    await expect.poll(() => read('/version'), { timeout: 5000 }).toBe('second')

    await writeFile(room, counter('two'))
    await expect.poll(() => read('/count'), { timeout: 5000 }).toBe('two')
    expect(server.environments.rsc).toBe(environment)
  } finally {
    await server.close()
  }
  expect(server.httpServer?.listening).toBe(false)
}, 30_000)

test('a custom local Worker can handle requests and delegate to the Waypoint server entry', async () => {
  vi.stubEnv('CLOUDFLARE_CF_FETCH_ENABLED', 'false')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })

  const file = join(root, 'server.ts')
  await writeFile(file, "export function startup() { throw new Error('Node startup executed') }")
  await writeFile(
    join(root, 'worker.ts'),
    `
    import handleRequest from '@reduxjs/waypoint-cloudflare/handler'
    export default {
      fetch(request) {
        if (new URL(request.url).pathname === '/direct') return new Response('worker')
        return handleRequest(request)
      },
    }
    `,
  )

  config.plugins = [waypoint(), cloudflare({ name: 'server-test', entrypoint: 'worker.ts' })]
  const server = await createServer(config)
  try {
    await server.listen()
    const origin = new URL(server.resolvedUrls!.local[0]!).origin
    expect(await (await fetch(origin + '/direct')).text()).toBe('worker')

    const response = await fetch(origin)
    expect(response.status).toBe(500)
    expect(await response.text()).toContain('Cloudflare Workers cannot run Waypoint startup')

    await writeFile(file, "export const fetch = () => new Response('server')")
    await expect.poll(async () => (await fetch(origin)).text(), { timeout: 5000 }).toBe('server')
  } finally {
    await server.close()
  }
}, 30_000)

test('Cloudflare rejects re-exported startup without evaluating the server entry', async () => {
  await writeFile(join(root, 'server.ts'), "export * from './monitor.server'")
  await writeFile(join(root, 'monitor.server.ts'), "throw new Error('executed'); export function startup() {}")
  config.plugins = [waypoint(), cloudflare({ name: 'server-test' })]
  await expect(build()).rejects.toThrow(/Cloudflare Workers.*startup.*fetch.*Node/)
}, 30_000)

const socketEntry = `
  export function startup({ server }) {
    const connections = new WeakSet()
    const connect = socket => connections.add(socket)
    const upgrade = (request, socket) => {
      if (request.url !== '/monitor') return
      const status = connections.has(socket) ? '101 Switching Protocols' : '400 Bad Request'
      socket.end('HTTP/1.1 ' + status + '\\r\\nConnection: Upgrade\\r\\nUpgrade: monitor\\r\\n\\r\\n')
    }

    server.on('connection', connect)
    server.on('upgrade', upgrade)

    return () => {
      server.off('connection', connect)
      server.off('upgrade', upgrade)
    }
  }
`

async function upgrade(origin: string) {
  const client = request(origin + '/monitor', {
    headers: { Connection: 'Upgrade', Upgrade: 'monitor' },
    signal: AbortSignal.timeout(5_000),
  })
  const upgraded = once(client, 'upgrade', { signal: AbortSignal.timeout(5_000) })
  client.end()

  const [response, socket] = await upgraded
  socket.destroy()
  expect(response.statusCode).toBe(101)
  expect(response.headers.upgrade).toBe('monitor')
}

test('startup can register connection and upgrade handlers on the standalone HTTP server', async () => {
  await writeFile(join(root, 'server.ts'), socketEntry)
  await build()
  await serveBuild(upgrade)
}, 30_000)

test('application upgrades coexist with live Vite HMR and listeners are removed on reload and close', async () => {
  const file = join(root, 'server.ts')
  await writeFile(file, socketEntry)
  const server = await createServer(config)
  const http = server.httpServer!
  const original = http.listeners('upgrade')
  const connections = http.listenerCount('connection')
  try {
    await server.listen()
    const origin = new URL(server.resolvedUrls!.local[0]!).origin
    await upgrade(origin)

    const socket = new WebSocket(origin.replace('http:', 'ws:'), 'vite-hmr')
    const message = async () => {
      const [event] = await once(socket, 'message', { signal: AbortSignal.timeout(8000) })
      return JSON.parse(event.data)
    }

    try {
      expect(await message()).toMatchObject({ type: 'connected' })
      const listener = http.listeners('upgrade').at(-1)
      const update = message()
      await writeFile(file, socketEntry + '\n')
      expect(await update).toMatchObject({ type: 'custom', event: 'rsc:update' })
      await expect.poll(() => http.listeners('upgrade').at(-1)).not.toBe(listener)
      await expect.poll(() => http.listenerCount('upgrade')).toBe(original.length + 1)
      expect(http.listenerCount('connection')).toBe(connections + 1)
      expect(socket.readyState).toBe(WebSocket.OPEN)
      await upgrade(origin)
    } finally {
      socket.close()
    }
  } finally {
    await server.close()
  }
  expect(http.listenerCount('connection')).toBe(connections)
  // Vite may have removed its own upgrade handler during close.
  expect(http.listeners('upgrade').every((listener) => original.includes(listener))).toBe(true)
}, 30_000)
