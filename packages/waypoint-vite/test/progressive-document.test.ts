import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { defineRoutes, layout, route } from '../../waypoint/src/index'
import { readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'
import { createUpstream } from './upstream'

type Handler = (request: Request) => Promise<Response>

const upstream = createUpstream({
  '/shell': 'Shell',
  '/board': 'Board',
  '/cards': 'Cards',
  '/card': 'Card',
  '/quiet': 'Quiet',
  '/hidden': 'Hidden',
  '/stamped': 'Stamped route',
  '/stamp': 'Stamp',
  '/stamp/alpha': 'Alpha stamp',
  '/stamp/beta': 'Beta stamp',
})
const hold = upstream.hold

let origin: string
let handle: Handler
let directory: string

beforeAll(async () => {
  origin = await upstream.listen()

  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'progressive-'))

  // Only the shell and the card have error boundaries. Every route except quiet, folded and stamps has a Pending view.
  const routes = defineRoutes([
    layout('./shell.tsx', [
      route('board', './board.tsx', [
        route('cards', './cards.tsx', [route('card', './card.tsx')]),
        route('stamped', './stamped.tsx'),
      ]),
      route('quiet', './quiet.tsx'),
      route('folded', './folded.tsx', [route('hidden', './hidden.tsx')]),
      route('stamps', './stamps.tsx'),
    ]),
  ])
  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/progressive/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes, store: './store.ts', middleware: './middleware.server.ts' })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  handle = (await import(pathToFileURL(join(directory, 'server.mjs')).href)).default
}, 60_000)

afterEach(() => {
  vi.restoreAllMocks()
  upstream.reset()
})

afterAll(async () => {
  await upstream.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

/** The markup of a document, without its scripts and comments. */
function markup(html: string) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '')
}

function requestDocument(path: string, init?: RequestInit) {
  return handle(new Request(new URL(path, origin), init))
}

describe('a streamed document', () => {
  test('shows each route as soon as it is ready, while its descendants wait behind their own Pending', async () => {
    const cards = hold('/cards')
    const card = hold('/card')

    const read = readDocument(await requestDocument('/board/cards/card'))
    let html = markup(await read('id="cards-pending"'))

    expect(html).toContain('<h1>Shell</h1>')
    expect(html).toContain('<section id="board"><h2>Board</h2>')
    expect(html).not.toContain('id="cards"')

    cards.succeed()
    html = markup(await read('id="card-pending"'))

    // The selector reads the cards that the loader dispatched, and so does the hook in the same view.
    expect(html).toContain('<p>Selected Cards, store Cards</p>')
    expect(html).not.toContain('id="card"')

    card.succeed()
    html = markup(await read())

    expect(html).toContain('<p id="card">Card</p>')
    expect(html).not.toContain('<h1>')
  })

  test('shows a pending route’s Pending while its ready child waits, and runs the child’s loader once', async () => {
    const board = hold('/board')
    const cards = hold('/cards')

    // The child's loader starts while its parent's is still held.
    const read = readDocument(await requestDocument('/board/cards/card'))
    let html = markup(await read('id="board-pending"'))
    await Promise.all([board.arrived, cards.arrived])

    expect(html).toContain('<h1>Shell</h1>')
    expect(html).not.toMatch(/id="cards"|cards-pending/)

    cards.succeed()
    board.succeed()
    html = markup(await read())

    expect(html).toContain('<section id="board"><h2>Board</h2>')
    expect(html).toContain('<section id="cards"><p>Selected Cards, store Cards</p>')
    expect(html).toContain('<p id="card">Card</p>')
    expect(upstream.requests('/cards')).toBe(1)
    expect(upstream.requests('/card')).toBe(1)
  })

  test('shows a route without its own Pending together with its parent, under the parent’s Pending', async () => {
    const quiet = hold('/quiet')

    const read = readDocument(await requestDocument('/quiet'))
    let html = markup(await read('id="shell-pending"'))
    await quiet.arrived

    expect(html).not.toContain('<h1>')

    quiet.succeed()
    html = markup(await read())

    expect(html).toContain('<h1>Shell</h1>')
    expect(html).toContain('<p id="quiet">Quiet</p>')
  })

  test('shows the inherited ErrorBoundary in place of a parent that waits for its child', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const quiet = hold('/quiet')

    const response = await requestDocument('/quiet')
    const read = readDocument(response)
    await read('id="shell-pending"')

    quiet.fail()
    const rest = await read()
    const html = markup(rest)

    expect(response.status).toBe(200)
    expect(html).toContain('<p id="shell-error">Shell unavailable</p>')
    expect(html).not.toContain('<h1>')
    expect(rest).not.toContain('Private upstream failure')
  })

  test('shows the inherited ErrorBoundary where a child would be when it fails after its parent appeared', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cards = hold('/cards')

    const response = await requestDocument('/board/cards')
    const read = readDocument(response)
    const first = await read('id="cards-pending"')

    cards.fail()
    const rest = await read()

    // The board has already been sent, so the shell's ErrorBoundary shows where the cards would be.
    expect(response.status).toBe(200)
    expect(markup(first)).toContain('<h2>Board</h2>')
    expect(markup(rest)).toContain('<p id="shell-error">Shell unavailable</p>')
    expect(first + rest).not.toContain('Private upstream failure')
  })

  test('shows a route’s own ErrorBoundary in its place and keeps the routes around it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const card = hold('/card')

    const read = readDocument(await requestDocument('/board/cards/card'))
    const shell = markup(await read('id="card-pending"'))

    card.fail()
    const html = markup(await read())

    expect(shell).toContain('<p>Selected Cards, store Cards</p>')
    expect(html).toContain('<p id="card-error">Card unavailable</p>')
    expect(html).not.toContain('shell-error')
  })

  test('doesn’t wait for a child its layout omits, and ends the child’s read with the document', async () => {
    const hidden = hold('/hidden')

    // The layout arrives, and the document ends, while the child's read is still held.
    const read = readDocument(await requestDocument('/folded/hidden'))
    const html = markup(await read('<p id="folded">Folded</p>')) + markup(await read())
    await hidden.closed

    expect(html).toContain('<h1>Shell</h1>')
    expect(html).toContain('</html>')
    expect(html).not.toContain('hidden-pending')
  })

  test('reaches a managed component once the progressive route that renders it is ready', async () => {
    const stamped = hold('/stamped')
    const stamp = hold('/stamp')

    const read = readDocument(await requestDocument('/board/stamped'))
    expect(markup(await read('id="stamped-pending"'))).toContain('<h2>Board</h2>')

    stamped.succeed()
    await stamp.arrived
    expect(markup(await read('id="stamp-pending"'))).toContain('<p>Stamped route</p>')

    stamp.succeed()
    expect(markup(await read())).toContain('<p id="stamp">Stamp</p>')
  })

  test('ends a child’s upstream read when the client disconnects after its parent appeared', async () => {
    const cards = hold('/cards')
    const disconnect = new AbortController()

    const read = readDocument(await requestDocument('/board/cards', { signal: disconnect.signal }))
    await read('id="cards-pending"')
    await cards.arrived

    disconnect.abort()

    await expect(read()).rejects.toThrow()
    await cards.closed
  })
})

describe('a complete document', () => {
  test('waits for every route, then has all of them in place', async () => {
    const cards = hold('/cards')
    const card = hold('/card')

    const responding = requestDocument('/board/cards/card?complete')
    await cards.arrived
    cards.succeed()
    await card.arrived
    card.succeed()

    const html = markup(await (await responding).text())

    expect(html).toContain(
      '<main><h1>Shell</h1><section id="board"><h2>Board</h2><section id="cards"><p>Selected Cards, store Cards</p>' +
        '<p id="card">Card</p></section></section></main>',
    )
    expect(html).not.toContain('pending')
  })

  test('shows the inherited ErrorBoundary in place of the route that owns it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cards = hold('/cards')

    const responding = requestDocument('/board/cards?complete')
    await cards.arrived
    cards.fail()

    const response = await responding
    const html = markup(await response.text())

    // Nothing was sent before the failure, so the shell's ErrorBoundary replaces the shell.
    expect(response.status).toBe(200)
    expect(html).toContain('<p id="shell-error">Shell unavailable</p>')
    expect(html).not.toMatch(/<h1>|<h2>/)
  })
})

describe('a managed component rendered more than once', () => {
  const kinds = [
    ['document', 'text/html'],
    ['navigation', 'text/x-component'],
  ] as const

  test.each(kinds)('runs its loader once for each distinct props in a %s', async (_kind, accept) => {
    const response = await requestDocument('/stamps', { headers: { Accept: accept } })
    const body = await response.text()

    // Two stamps share alpha's read, and the third reads beta's.
    expect(body).toContain('Alpha stamp')
    expect(body).toContain('Beta stamp')
    expect(upstream.requests('/stamp/alpha')).toBe(1)
    expect(upstream.requests('/stamp/beta')).toBe(1)
  })

  test.each(kinds)('closes its shared and distinct reads when the %s response is canceled', async (_kind, accept) => {
    const alpha = hold('/stamp/alpha')
    const beta = hold('/stamp/beta')

    const response = await requestDocument('/stamps', { headers: { Accept: accept } })
    await Promise.all([alpha.arrived, beta.arrived])

    // The reader stops reading the response. The loaders' reads end with it, though the client is still connected.
    await response.body!.cancel()
    await Promise.all([alpha.closed, beta.closed])
  })
})

test('a navigation streams a ready parent before its child', async () => {
  const cards = hold('/cards')

  const response = await requestDocument('/board/cards', { headers: { Accept: 'text/x-component' } })
  const read = readDocument(response)

  expect(await read('"Board"')).not.toContain('"Cards"')

  cards.succeed()
  expect(await read()).toContain('"Cards"')
  expect(upstream.requests('/cards')).toBe(1)
})
