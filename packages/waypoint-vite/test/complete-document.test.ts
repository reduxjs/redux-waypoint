import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { defineRoutes, route } from '../../waypoint/src/index'
import { deferred, readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>
type Reply = { status: number; text: string }

/** Reads answer right away with this text unless a test holds them. */
const samples: Record<string, string> = {
  '/title': 'Quarterly plan',
  '/note': 'Ship the plan',
  '/stamp': 'Stamped',
  '/report': 'Deferred report. '.repeat(2_000),
  '/remark': 'Remarked',
}

type Held = {
  reply: ReturnType<typeof deferred<Reply>>
  arrived: ReturnType<typeof deferred<void>>
  closed: ReturnType<typeof deferred<void>>
}

const held = new Map<string, Held>()

/** Stand-in for the service the fixture's loaders read. Requests to the application use this server's origin. */
const upstream = createServer(async (request, response) => {
  const path = request.url ?? '/'
  const read = held.get(path)
  if (!read) {
    response.end(samples[path] ?? path)
    return
  }

  read.arrived.resolve()
  response.once('close', () => read.closed.resolve())

  const { status, text } = await read.reply.promise
  if (!response.destroyed) response.writeHead(status).end(text)
})

/** Hold the next read of `path` until the test answers it. */
function hold(path: string) {
  const read: Held = { reply: deferred<Reply>(), arrived: deferred<void>(), closed: deferred<void>() }
  held.set(path, read)

  return {
    arrived: read.arrived.promise,
    closed: read.closed.promise,
    succeed: () => read.reply.resolve({ status: 200, text: samples[path] ?? path }),
    fail: () => read.reply.resolve({ status: 503, text: 'Unavailable' }),
  }
}

let origin: string
let handle: Handler
let directory: string

beforeAll(async () => {
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')

  const address = upstream.address()
  if (typeof address !== 'object' || !address) throw new Error('Expected a TCP listener')
  origin = `http://127.0.0.1:${address.port}`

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
  vi.restoreAllMocks()
  for (const { reply } of held.values()) reply.resolve({ status: 200, text: '' })
  held.clear()
})

afterAll(async () => {
  const closed = once(upstream, 'close')
  upstream.close()
  upstream.closeAllConnections()
  await closed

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

  test('shows a route’s Error view in place of a failed loader', async () => {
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

  test('shows a managed component’s Error view in place of its failed loader', async () => {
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

  test('answers with a 500 page when no Error view presents a loader’s failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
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
    vi.spyOn(console, 'error').mockImplementation(() => {})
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
