import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'

import { defineRoutes, route } from '../../waypoint/src/index'
import { deferred, readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

/** The session service gives Ada this credential. The application must never send it to the browser. */
const serviceToken = 'service-token-sentinel'

/** The paths the services received during the current test, in the order they arrived. */
const arrivals: string[] = []

/** The badge service waits for this before it answers, so a test can watch the component suspend. */
let badgeAnswer: Promise<void>

/**
 * Stand-ins for the session and project services that the fixture's middleware and loaders call. Requests to the
 * application use this server's origin, so every service URL they resolve against the request arrives here.
 */
const services = createServer(async (request, response) => {
  const path = request.url ?? '/'
  const authorized = request.headers.authorization === `Bearer ${serviceToken}`
  arrivals.push(path)

  if (path === '/session' && request.headers.cookie === 'session=ada') {
    response.end(JSON.stringify({ name: 'Ada', token: serviceToken }))
  } else if (path === '/access/alpha' && authorized) {
    response.end()
  } else if (path === '/badge' && authorized) {
    await badgeAnswer
    response.end('Badge for Ada')
  } else {
    response.writeHead(403).end()
  }
})

let origin: string
let directory: string
let handle: Handler

beforeAll(async () => {
  services.listen(0, '127.0.0.1')
  await once(services, 'listening')

  const address = services.address()
  if (typeof address !== 'object' || !address) throw new Error('Expected a TCP listener')
  origin = `http://127.0.0.1:${address.port}`

  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'middleware-'))

  const routes = defineRoutes([route('projects/:id', './guarded.tsx')])
  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/middleware/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes, middleware: './middleware.server.ts' })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  const entry: { default: Handler } = await import(pathToFileURL(join(directory, 'server.mjs')).href)
  handle = entry.default
}, 60_000)

beforeEach(() => {
  arrivals.length = 0
  badgeAnswer = Promise.resolve()
})

afterAll(async () => {
  const closed = once(services, 'close')
  services.close()
  services.closeAllConnections()
  await closed

  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

const requestHeaders = {
  document: {},
  navigation: { Accept: 'text/x-component' },
  revalidation: { Accept: 'text/x-component', 'X-Waypoint-Revalidate': '1' },
}

function requestProject(id: string, kind: keyof typeof requestHeaders, viewer: 'ada' | 'anonymous' = 'ada') {
  const headers = new Headers(requestHeaders[kind])
  if (viewer === 'ada') headers.set('Cookie', 'session=ada')

  return handle(new Request(`${origin}/projects/${id}`, { headers }))
}

function inlineFlight(html: string) {
  const chunks = html.matchAll(/\(self\.__FLIGHT_DATA\|\|=\[\]\)\.push\(("(?:[^"\\]|\\.)*")\)/g)

  return Array.from(chunks, ([, chunk = '']) => String(JSON.parse(chunk))).join('')
}

async function builtCode(environment: 'rsc' | 'ssr' | 'client') {
  const output = join(directory, environment)
  const scripts = (await readdir(output, { recursive: true })).filter((file) => file.endsWith('.js'))

  return (await Promise.all(scripts.map((file) => readFile(join(output, file), 'utf8')))).join('\n')
}

test('a document runs each middleware once while its managed component suspends', async () => {
  const badge = deferred<void>()
  badgeAnswer = badge.promise

  try {
    const response = await requestProject('alpha', 'document')
    const read = readDocument(response)

    // The shell shows the component's Pending view. React retries the component once the badge arrives.
    let html = await read('Waiting for the viewer badge')
    badge.resolve()
    html += await read()

    expect(response.status).toBe(200)
    expect(html).toContain('<p>Badge for Ada</p>')
    expect(arrivals).toEqual(['/session', '/access/alpha', '/badge'])
  } finally {
    badge.resolve()
  }
})

test.each(['navigation', 'revalidation'] as const)(
  'a Flight %s runs each middleware once while discovery reaches the managed component',
  async (kind) => {
    const response = await requestProject('alpha', kind)

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Badge for Ada')
    expect(arrivals).toEqual(['/session', '/access/alpha', '/badge'])
  },
)

test.each(['document', 'navigation', 'revalidation'] as const)(
  'an anonymous %s is redirected to sign in before the access check or any loader',
  async (kind) => {
    const response = await requestProject('alpha', kind, 'anonymous')

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(`${origin}/sign-in`)
    expect(response.headers.get('Vary')).toBe('Accept, X-Waypoint-Component')
    expect(arrivals).toEqual(['/session'])
  },
)

test.each(['document', 'navigation', 'revalidation'] as const)(
  'a %s for a project the viewer cannot open is denied before the component loader starts',
  async (kind) => {
    const response = await requestProject('beta', kind)

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Forbidden')
    expect(arrivals).toEqual(['/session', '/access/beta'])
  },
)

test('the credential in the request context never reaches the browser', async () => {
  const html = await (await requestProject('alpha', 'document')).text()
  const flight = await (await requestProject('alpha', 'navigation')).text()

  // Each delivery has the badge that the component loader requested with the credential.
  for (const delivered of [html, inlineFlight(html), flight]) {
    expect(delivered).toContain('Badge for Ada')
    expect(delivered).not.toContain(serviceToken)
  }
})

test('only the RSC build includes the application middleware', async () => {
  // The session lookup is code from the middleware module.
  expect(await builtCode('rsc')).toContain('/session')
  expect(await builtCode('ssr')).not.toContain('/session')
  expect(await builtCode('client')).not.toContain('/session')
})
