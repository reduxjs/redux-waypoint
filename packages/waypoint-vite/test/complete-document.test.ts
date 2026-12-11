import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

import { defineRoutes, route } from '../../waypoint/src/index'
import { readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { expectServerError } from './expected-server-error'
import { sourceAliases } from './source-aliases'
import { createUpstream } from './upstream'

type Handler = (request: Request) => Promise<Response>

/** Reads answer right away with this text unless a test holds them. */
const samples: Record<string, string> = {
  '/title': 'Quarterly plan',
  '/note': 'Ship the plan',
  '/stamp': 'Stamped',
  '/report': 'Deferred report. '.repeat(2_000),
  '/remark': 'Remarked',
}

const upstream = createUpstream(samples)
const hold = upstream.hold

let origin: string
let handle: Handler
let directory: string

beforeAll(async () => {
  origin = await upstream.listen()

  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'complete-'))

  const routes = defineRoutes([
    route('notes', './notes.tsx'),
    route('page', './page.tsx'),
    route('unowned', './unowned.tsx'),
    route('forever', './forever.tsx'),
  ])
  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/complete/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes, middleware: './middleware.server.ts' })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  handle = (await import(pathToFileURL(join(directory, 'server.mjs')).href)).default
}, 60_000)

afterEach(() => {
  upstream.reset()
})

afterAll(async () => {
  await upstream.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

/** Whether `promise` settles within a short wait. Only a test that expects it not to settle uses this. */
async function settlesSoon(promise: Promise<unknown>) {
  let settled = false
  void promise.then(
    () => (settled = true),
    () => (settled = true),
  )
  await delay(100)

  return settled
}

/** The markup of a document, without its scripts and comments. */
function markup(html: string) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '')
}

/** React moves streamed content into place with a script: a hidden copy, a pending boundary, or the call that swaps it. */
const outOfPlace = /<div hidden id="S:\d+">|<!--\$\?-->|\$RC\(/

describe('a complete document', () => {
  test('waits for the route and component loaders, then has all of its content in place', async () => {
    const title = hold('/title')
    const note = hold('/note')
    const stamp = hold('/stamp')

    const responding = handle(new Request(`${origin}/page?complete`))
    await Promise.all([title.arrived, note.arrived])

    // React reaches the managed component, and starts its loader, once the route's view can render.
    title.succeed()
    await stamp.arrived
    note.succeed()
    expect(await settlesSoon(responding)).toBe(false)

    stamp.succeed()
    const response = await responding
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(markup(html)).toContain(
      '<main><h1>Quarterly plan</h1><p id="note">Ship the plan</p><p id="stamp">Stamped</p></main>',
    )
    expect(html).not.toMatch(/page-pending|note-pending|stamp-pending/)
    expect(html).not.toMatch(outOfPlace)

    // The browser can still hydrate it: the page loads its client entry and has the Flight data for its content.
    expect(html).toMatch(/<script[^>]*>import\("\/assets\/[^"]+"\)<\/script>/)
    expect(html).toContain('self.__FLIGHT_DATA')
  })

  test('shows a route’s ErrorBoundary in place of a failed loader', async () => {
    expectServerError('Private upstream failure for /title', 'Module "./page.tsx" failed.')
    const title = hold('/title')

    const responding = handle(new Request(`${origin}/page?complete`))
    await title.arrived
    title.fail()

    const response = await responding
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(markup(html)).toContain('<p id="page-error">Page unavailable</p>')
    expect(html).not.toContain('Private upstream failure')
    expect(html).not.toMatch(outOfPlace)
  })

  test('shows a managed component’s ErrorBoundary in place of its failed loader', async () => {
    expectServerError('Private upstream failure for /stamp', 'Component "components/Stamp.tsx" failed.')
    const stamp = hold('/stamp')

    const responding = handle(new Request(`${origin}/page?complete`))
    await stamp.arrived
    stamp.fail()

    const response = await responding
    const html = markup(await response.text())

    expect(response.status).toBe(200)
    expect(html).toContain(
      '<h1>Quarterly plan</h1><p id="note">Ship the plan</p><p id="stamp-error">Stamp unavailable</p>',
    )
    expect(html).not.toContain('Private upstream failure')
  })

  test('answers with a 500 page when no ErrorBoundary presents a loader’s failure', async () => {
    expectServerError('Private upstream failure for /title', 'Module "./unowned.tsx" failed.')
    const title = hold('/title')

    const responding = handle(new Request(`${origin}/unowned?complete`))
    await title.arrived
    title.fail()

    const response = await responding
    const html = await response.text()

    expect(response.status).toBe(500)
    expect(html).not.toContain('unowned-pending')
    expect(html).not.toContain('Private upstream failure')
  })

  test('answers with a 500 page when content fails to render after the page’s first part', async () => {
    expectServerError('Private upstream failure for /note')
    const note = hold('/note')

    const responding = handle(new Request(`${origin}/page?complete`))
    await note.arrived
    note.fail()

    const response = await responding
    const html = await response.text()

    expect(response.status).toBe(500)
    expect(html).not.toContain('Quarterly plan')
    expect(html).not.toContain('Private upstream failure')
  })

  test('stops waiting and ends the loaders’ work when the client disconnects', async () => {
    const title = hold('/title')
    const stamp = hold('/stamp')
    const disconnect = new AbortController()

    const responding = handle(new Request(`${origin}/page?complete`, { signal: disconnect.signal }))
    await title.arrived
    title.succeed()
    await stamp.arrived

    disconnect.abort()

    await expect(responding).rejects.toThrow()
    await stamp.closed
  })

  test('stops waiting for a loader field that ignores the disconnect and never settles', async () => {
    const disconnect = new AbortController()
    const responding = handle(new Request(`${origin}/forever?complete`, { signal: disconnect.signal }))

    expect(await settlesSoon(responding)).toBe(false)
    disconnect.abort()

    await expect(responding).rejects.toThrow()
  })

  test('a client navigation to the same page still streams its Flight data', async () => {
    const note = hold('/note')
    const stamp = hold('/stamp')

    const response = await handle(new Request(`${origin}/page?complete`, { headers: { Accept: 'text/x-component' } }))
    const read = readDocument(response)

    expect(response.headers.get('Content-Type')).toBe('text/x-component')
    expect(await read('Quarterly plan')).not.toContain('Ship the plan')

    note.succeed()
    stamp.succeed()
    expect(await read()).toContain('Ship the plan')
  })
})

describe('a streamed document', () => {
  test('sends its first part before the loaders finish, and later content moves into place with a script', async () => {
    const title = hold('/title')
    const note = hold('/note')
    const stamp = hold('/stamp')

    const read = readDocument(await handle(new Request(`${origin}/page`)))
    expect(await read('Loading page')).not.toContain('Quarterly plan')

    title.succeed()
    let html = await read('Quarterly plan')
    expect(html).not.toContain('Ship the plan')

    note.succeed()
    stamp.succeed()
    html += await read()

    expect(html).toMatch(/<div hidden id="S:\d+">/)
    expect(html).toContain('<p id="note">Ship the plan</p>')
    expect(html).toContain('<p id="stamp">Stamped</p>')
  })
})

/** Read the name of the field that names the save action from the page's form. */
async function saveField() {
  const page = await (await handle(new Request(`${origin}/notes`))).text()
  return /<input type="hidden" name="(\$waypoint-action:[^"]+)"\/>/.exec(page)![1]!
}

/** Submit the page's form as a browser does without JavaScript, with the field that names its action. */
function submitNote(field: string, note: string) {
  return handle(
    new Request(`${origin}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
      body: new URLSearchParams([
        [field, ''],
        ['note', note],
      ]),
    }),
  )
}

describe('the page for an invalid native submission', () => {
  test('streams an ordinary GET of the same page', async () => {
    const remark = hold('/remark')

    const read = readDocument(await handle(new Request(`${origin}/notes`)))
    expect(await read('Loading remark')).not.toContain('Remarked')

    remark.succeed()
    expect(await read()).toMatch(/<div hidden id="S:\d+"><p id="remark">Remarked<\/p><\/div>/)
  })

  test('is complete without asking, so it works without JavaScript', async () => {
    const field = await saveField()
    const remark = hold('/remark')

    const responding = submitNote(field, '')
    await remark.arrived
    expect(await settlesSoon(responding)).toBe(false)

    remark.succeed()
    const response = await responding
    const html = await response.text()

    expect(response.status).toBe(422)
    expect(html).toContain('<output>Write a note.</output>')
    expect(html).toContain(`<p id="report">${samples['/report']}</p>`)
    expect(html).toContain('<p id="remark">Remarked</p>')
    expect(html).not.toMatch(/report-pending|remark-pending/)
    expect(html).not.toMatch(outOfPlace)
  })
})

test('overlapping documents keep their own shell, and Flight only returns the route', async () => {
  const title = hold('/title')
  const render = (nonce: string, label: string, path: string, accept = 'text/html') =>
    handle(new Request(origin + path, { headers: { Accept: accept, 'X-Test-Nonce': nonce, 'X-Test-Document': label } }))

  const first = render('firstNonce', 'first-shell', '/page?complete')
  await title.arrived
  const second = await render('secondNonce', 'second-shell', '/page')
  title.succeed()

  const complete = await first
  for (const [response, nonce, label, other] of [
    [complete, 'firstNonce', 'first-shell', 'secondNonce'],
    [second, 'secondNonce', 'second-shell', 'firstNonce'],
  ] as const) {
    const html = await response.text()
    expect(response.headers.get('Content-Security-Policy')).toBeNull()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(html).toContain(`data-document="${label}"`)
    expect(html).not.toContain(other)
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)]
    expect(scripts.length).toBeGreaterThan(1)
    for (const [tag] of scripts) expect(tag).toContain(`nonce="${nonce}"`)
    expect(html.replace(/<script\b[^>]*>/gi, '')).not.toContain(nonce)
  }

  const flight = await render('flightNonce', 'flight-shell', '/page', 'text/x-component')
  expect(flight.headers.get('Content-Type')).toBe('text/x-component')
  expect(await flight.text()).not.toMatch(/flightNonce|flight-shell/)
})

test.each([
  ['?endpoint', 'Application endpoint'],
  ['?native', 'Native loader response'],
])('a configured nonce leaves an application-owned response alone (%s)', async (query, body) => {
  const answer = await handle(new Request(origin + '/page' + query, { headers: { 'X-Test-Nonce': 'unusedNonce' } }))
  expect(answer.headers.get('Cache-Control')).toBe('public')
  expect(answer.headers.get('Content-Security-Policy')).toBeNull()
  expect(await answer.text()).toBe(body)
})

test('rejects a malformed nonce before embedding it in HTML', async () => {
  expectServerError('documentNonce must be a nonempty base64 or base64url string.')
  const answer = await handle(new Request(origin + '/page', { headers: { 'X-Test-Nonce': 'invalid"value' } }))
  expect(answer.status).toBe(500)
  expect(await answer.text()).not.toContain('invalid"value')
})
