import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

import { createWaypointServer } from '../../waypoint-server/src'
import { defineRoutes, layout, route } from '../../waypoint/src/index'
import { waypoint } from '../src'
import { sessionToken } from './fixtures/loader-responses/shell'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

let directory: string
let handle: Handler

beforeAll(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'loader-responses-'))

  const routes = defineRoutes([layout('./shell.tsx', [route('reports/:id', './report.tsx')])])
  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/loader-responses/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  const entry: { default: Handler } = await import(pathToFileURL(join(directory, 'server.mjs')).href)
  handle = entry.default
}, 60_000)

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

const requestHeaders = {
  document: {},
  navigation: { Accept: 'text/x-component' },
  revalidation: { Accept: 'text/x-component', 'X-Waypoint-Revalidate': '1' },
}

function requestReport(id: string, kind: keyof typeof requestHeaders) {
  return handle(new Request(`https://example.com/reports/${id}`, { headers: requestHeaders[kind] }))
}

const reportCookies = [`session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax`, 'theme=dark; Path=/; SameSite=Lax']

test('the standalone HTTP server preserves each cookie on a document and a loader redirect', async () => {
  const server = await createWaypointServer(directory, '.')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')

    for (const [id, status] of [
      ['q3', 202],
      ['moved', 302],
    ] as const) {
      const answer = await fetch(`http://127.0.0.1:${address.port}/reports/${id}`, { redirect: 'manual' })
      expect(answer.status).toBe(status)
      expect(answer.headers.getSetCookie()).toEqual(reportCookies)
      await answer.body?.cancel()
    }
  } finally {
    const closed = once(server, 'close')
    server.close()
    await closed
  }
})

test('a document has the routes’ status and headers, and the session token only in Set-Cookie', async () => {
  const page = await requestReport('missing', 'document')
  const html = await page.text()

  expect(page.status).toBe(404)
  expect(page.headers.get('Content-Type')).toMatch(/^text\/html/)
  expect(page.headers.getSetCookie()).toEqual(reportCookies)
  expect(page.headers.get('Cache-Control')).toBe('private, max-age=60')
  expect(page.headers.get('Vary')).toBe('Cookie, accept, X-Waypoint-Component, X-Waypoint-Revalidate')

  // The document has the rendered page, the store's state and the inline Flight data, but not the header values.
  expect(html).toContain('There’s no report with that ID.')
  expect(html).not.toContain(sessionToken)
  expect(html).not.toContain('private, max-age=60')
})

test.each(['navigation', 'revalidation'] as const)(
  'a Flight %s has the routes’ status and cookies, stays uncached, and never has the token in its body',
  async (kind) => {
    const answer = await requestReport('missing', kind)
    const body = await answer.text()

    expect(answer.status).toBe(404)
    expect(answer.headers.get('Content-Type')).toBe('text/x-component')
    expect(answer.headers.get('Cache-Control')).toBe('no-store')
    expect(answer.headers.getSetCookie()).toEqual(reportCookies)
    expect(answer.headers.get('Vary')).toBe('Cookie, accept, X-Waypoint-Component, X-Waypoint-Revalidate')
    // The browser renders the route's view from its unwrapped record.
    expect(body).toContain('["report",null]')
    expect(body).not.toContain(sessionToken)
  },
)

test('the deepest route’s status wins over the default', async () => {
  const page = await requestReport('q3', 'navigation')

  expect(page.status).toBe(202)
  expect(await page.text()).toContain('Third quarter')
})

/** The shell's loader, the report's middleware and Waypoint each vary the public report on their own fields. */
const publicReportVary = 'Cookie, accept, Accept-Language, X-Waypoint-Component, X-Waypoint-Revalidate'

/** The public reports and their titles. Route middleware relays the annual report through an async generator. */
const publicReports = [
  ['q3', 'Third quarter'],
  ['annual', 'Annual report'],
] as const

test.each(publicReports)(
  'the public %s report’s document keeps the cache policy that its route middleware chose',
  async (id, title) => {
    const page = await requestReport(id, 'document')

    expect(page.status).toBe(202)
    expect(page.headers.get('Cache-Control')).toBe('public, max-age=600')
    expect(page.headers.get('CDN-Cache-Control')).toBe('max-age=3600')
    expect(page.headers.get('Vary')).toBe(publicReportVary)
    expect(await page.text()).toContain(title)
  },
)

test.each([
  ['navigation', 'q3', 'Third quarter'],
  ['revalidation', 'q3', 'Third quarter'],
  ['navigation', 'annual', 'Annual report'],
  ['revalidation', 'annual', 'Annual report'],
] as const)(
  'a Flight %s of the public %s report stays unstored after its route middleware chose a cache policy',
  async (kind, id, title) => {
    const answer = await requestReport(id, kind)

    expect(answer.status).toBe(202)
    expect(answer.headers.get('Content-Type')).toBe('text/x-component')
    expect(answer.headers.get('Cache-Control')).toBe('no-store')
    expect(answer.headers.get('CDN-Cache-Control')).toBeNull()
    expect(answer.headers.get('Vary')).toBe(publicReportVary)
    expect(await answer.text()).toContain(title)
  },
)

test.each(['navigation', 'revalidation'] as const)(
  'protects a %s even when middleware wraps and relabels its stream',
  async (kind) => {
    const answer = await requestReport('annual?download', kind)

    expect(answer.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(answer.headers.get('Cache-Control')).toBe('no-store')
    expect(answer.headers.get('CDN-Cache-Control')).toBeNull()
    expect(await answer.text()).toContain('Annual report')
  },
)

test('an application endpoint can choose the cache policy of its own Flight-typed response', async () => {
  const answer = await requestReport('annual?export', 'navigation')

  expect(answer.headers.get('Cache-Control')).toBe('public, max-age=90')
  expect(answer.headers.get('Content-Type')).toBe('text/x-component')
  expect(await answer.text()).toBe('Application export')
})

test.each(['document', 'navigation'] as const)('a loader’s thrown Response answers a %s request', async (kind) => {
  const answer = await requestReport('gone', kind)

  expect(answer.status).toBe(410)
  expect(await answer.text()).toBe('This report was deleted.')
  // The route's own Response keeps its headers, and isn't Flight, so it has no cache policy. The shell above it still
  // renews the session.
  expect(answer.headers.get('Content-Type')).toBe('text/plain;charset=UTF-8')
  expect(answer.headers.get('Cache-Control')).toBeNull()
  expect(answer.headers.getSetCookie()).toEqual(reportCookies)
  expect(answer.headers.get('Vary')).toBe('Accept, X-Waypoint-Component, X-Waypoint-Revalidate')
})

test.each(['document', 'navigation', 'revalidation'] as const)('a loader redirects a %s request', async (kind) => {
  const answer = await requestReport('moved', kind)

  expect(answer.status).toBe(kind === 'navigation' ? 204 : 302)
  expect(answer.headers.get(kind === 'navigation' ? 'X-Waypoint-Redirect' : 'Location')).toBe(
    'https://example.com/reports/q3',
  )
  expect(answer.headers.getSetCookie()).toEqual(reportCookies)
})

test('HEAD has the status and headers that GET has, without rendering', async () => {
  const head = await handle(new Request('https://example.com/reports/missing', { method: 'HEAD' }))

  expect(head.status).toBe(404)
  expect(head.headers.getSetCookie()).toHaveLength(2)
  expect(head.headers.get('Cache-Control')).toBe('private, max-age=60')
  expect(head.body).toBeNull()
})

/** Read the report whose loader fails, with the failure's log kept out of the test output. */
async function requestBrokenReport(method: 'GET' | 'HEAD') {
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})

  try {
    return await handle(new Request('https://example.com/reports/broken', { method }))
  } finally {
    report.mockRestore()
  }
}

test('a handled loader failure answers 500 and keeps cookies without publishing the page', async () => {
  const page = await requestBrokenReport('GET')

  expect(page.status).toBe(500)
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect(page.headers.get('CDN-Cache-Control')).toBeNull()
  expect(page.headers.getSetCookie()).toHaveLength(2)
  // The middleware adds Accept-Language only when next() returns a successful response.
  expect(page.headers.get('Vary')).toBe('Cookie, accept, X-Waypoint-Component, X-Waypoint-Revalidate')
  expect(await page.text()).toContain('This report can’t be shown right now.')
})

test('HEAD of a page that shows a loader’s failure has the status and headers that GET has', async () => {
  const head = await requestBrokenReport('HEAD')
  const page = await requestBrokenReport('GET')

  expect(head.status).toBe(page.status)
  expect(head.headers.get('Cache-Control')).toBe('no-store')
  expect([...head.headers]).toEqual([...page.headers])
  expect(head.body).toBeNull()
  await page.body?.cancel()
})
