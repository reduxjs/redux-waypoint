import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'

import { defineRoutes, route } from '../../waypoint/src/index'
import { deferred, readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

/** The session service gives Ada this credential. The application must never send it to the browser. */
const serviceToken = 'service-token-sentinel'

/** Grace signs in with a credential of her own, so a test can tell whose request a service read belongs to. */
const graceToken = 'grace-token-sentinel'

/** Each session cookie the session service knows, with the viewer it names and that viewer's credential. */
const sessions = new Map([
  ['session=ada', { name: 'Ada', token: serviceToken }],
  ['session=grace', { name: 'Grace', token: graceToken }],
])

/** The paths the services received during the current test, in the order they arrived. */
const arrivals: string[] = []

/** The credential that each badge read carried during the current test, in the order the reads arrived. */
const badgeCredentials: string[] = []

type BadgeHold = { arrived: ReturnType<typeof deferred<void>>; answer: ReturnType<typeof deferred<void>> }

/** The next badge read for each viewer waits for its answer here, so a test can keep that request open. */
const badgeHolds = new Map<string, BadgeHold>()

/**
 * Hold the next badge read for `viewer` until the test releases it. Later reads for that viewer answer at once, so a
 * second request that ran the component loader again finishes while the first one waits.
 */
function holdBadge(viewer: string) {
  const hold: BadgeHold = { arrived: deferred<void>(), answer: deferred<void>() }
  badgeHolds.set(viewer, hold)

  return { arrived: hold.arrived.promise, release: () => hold.answer.resolve() }
}

/**
 * Stand-ins for the session and project services that the fixture's middleware and loaders call. Requests to the
 * application use this server's origin, so every service URL they resolve against the request arrives here.
 */
const services = createServer(async (request, response) => {
  const path = request.url ?? '/'
  const credential = request.headers.authorization?.replace(/^Bearer /, '')
  const viewer = [...sessions.values()].find(({ token }) => token === credential)?.name
  arrivals.push(path)

  const session = sessions.get(request.headers.cookie ?? '')

  if (path === '/session' && session) {
    response.end(JSON.stringify(session))
  } else if (path === '/access/alpha' && viewer) {
    response.end()
  } else if (path === '/badge' && credential && viewer) {
    badgeCredentials.push(credential)

    // The badge names the viewer whose credential the read carried.
    const hold = badgeHolds.get(viewer)
    badgeHolds.delete(viewer)
    hold?.arrived.resolve()
    await hold?.answer.promise

    response.end(`Badge for ${viewer}`)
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

  const routes = defineRoutes([route('projects/:id', './guarded.tsx'), route('broken', './failure.server.tsx')])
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
  badgeCredentials.length = 0
})

afterEach(() => {
  // Answer any read a failed test left waiting, so its request can end.
  for (const { answer } of badgeHolds.values()) answer.resolve()
  badgeHolds.clear()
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
  component: {
    Accept: 'text/x-component',
    'Sec-Fetch-Site': 'same-origin',
    'X-Waypoint-Component': encodeURIComponent('components/ViewerBadge.tsx'),
    'X-Waypoint-Component-Props': encodeURIComponent('{}'),
  },
}

function requestProject(id: string, kind: keyof typeof requestHeaders, viewer: 'ada' | 'grace' | 'anonymous' = 'ada') {
  const headers = new Headers(requestHeaders[kind])
  if (viewer !== 'anonymous') headers.set('Cookie', `session=${viewer}`)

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
  const badge = holdBadge('Ada')

  const response = await requestProject('alpha', 'document')
  const read = readDocument(response)

  // The shell shows the component's Pending view. React retries the component once the badge arrives.
  let html = await read('Waiting for the viewer badge')
  badge.release()
  html += await read()

  expect(response.status).toBe(200)
  expect(html).toContain('<p>Badge for Ada</p>')
  expect(arrivals).toEqual(['/session', '/access/alpha', '/badge'])
})

test.each(['navigation', 'revalidation', 'component'] as const)(
  'a Flight %s request runs each middleware once before the component loader',
  async (kind) => {
    const response = await requestProject('alpha', kind)

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Badge for Ada')
    expect(arrivals).toEqual(['/session', '/access/alpha', '/badge'])
  },
)

test.each(['document', 'navigation', 'revalidation', 'component'] as const)(
  'an anonymous %s is redirected to sign in before the access check or any loader',
  async (kind) => {
    const response = await requestProject('alpha', kind, 'anonymous')

    const visibleRedirect = kind === 'navigation' || kind === 'component'
    expect(response.status).toBe(visibleRedirect ? 204 : 303)
    expect(response.headers.get(visibleRedirect ? 'X-Waypoint-Redirect' : 'Location')).toBe(`${origin}/sign-in`)
    expect(response.headers.get('Vary')).toBe('Accept, X-Waypoint-Component, X-Waypoint-Revalidate')
    expect(arrivals).toEqual(['/session'])
  },
)

test.each(['document', 'navigation', 'revalidation', 'component'] as const)(
  'a %s for a project the viewer cannot open is denied before the component loader starts',
  async (kind) => {
    const response = await requestProject('beta', kind)

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Forbidden')
    expect(arrivals).toEqual(['/session', '/access/beta'])
  },
)

test.each(['document', 'navigation'] as const)(
  'overlapping %s requests from two viewers each read with their own credential and show only their own badge',
  async (kind) => {
    // Ada's request stays open in her component loader while Grace's request runs from start to finish.
    const adaBadge = holdBadge('Ada')
    const adaResponse = requestProject('alpha', kind, 'ada')
    await adaBadge.arrived

    const grace = await (await requestProject('alpha', kind, 'grace')).text()

    adaBadge.release()
    const ada = await (await adaResponse).text()

    expect(badgeCredentials).toEqual([serviceToken, graceToken])
    expect(ada).toContain('Badge for Ada')
    expect(ada).not.toContain('Badge for Grace')
    expect(grace).toContain('Badge for Grace')
    expect(grace).not.toContain('Badge for Ada')
  },
)

test('overlapping Flight requests for the same component input each run its loader', async () => {
  const earlierBadge = holdBadge('Ada')
  const earlier = requestProject('alpha', 'navigation')
  await earlierBadge.arrived

  // The later request reads its own badge instead of waiting for the earlier request's read.
  const later = await (await requestProject('alpha', 'navigation')).text()
  expect(later).toContain('Badge for Ada')
  expect(badgeCredentials).toEqual([serviceToken, serviceToken])

  earlierBadge.release()
  expect(await (await earlier).text()).toContain('Badge for Ada')
})

test('the credential in the request context never reaches the browser', async () => {
  const html = await (await requestProject('alpha', 'document')).text()
  const flight = await (await requestProject('alpha', 'navigation')).text()
  const component = await (await requestProject('alpha', 'component')).text()

  // Each delivery has the badge that the component loader requested with the credential.
  for (const delivered of [html, inlineFlight(html), flight, component]) {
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

test.each([
  ['/projects/alpha?failBadge', 'component', 'components/ViewerBadge.tsx', 'private badge failure'],
  ['/broken', 'render', undefined, 'private Flight render failure'],
] as const)('the built middleware module reports server errors from %s', async (path, phase, file, message) => {
  const report = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const request = new Request(origin + path, { headers: { Cookie: 'session=ada' } })
    const response = await handle(request)
    expect(await response.text()).not.toContain(message)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(
      'server-error-fixture',
      expect.objectContaining({ message }),
      request.url,
      phase,
      file,
    )
  } finally {
    report.mockRestore()
  }
})
