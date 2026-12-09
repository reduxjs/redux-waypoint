import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { routes } from './fixtures/server-queries/routes'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

const root = fileURLToPath(new URL('./fixtures/server-queries/', import.meta.url))
const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))

/** Text that only the shelf's implementation has: its connection string, with the database password. */
const implementationOnly = /server-query-implementation-only|hunter2/

let directory: string
let handle: Handler

beforeAll(async () => {
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'server-queries-'))

  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes, store: './store.ts', middleware: './middleware.server.ts' })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  handle = (await import(pathToFileURL(join(directory, 'server.mjs')).href)).default
}, 60_000)

afterAll(async () => {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

/** The markup of a document, without its scripts and comments. */
function markup(html: string) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '')
}

/** Send a request as a signed-in reader. */
function request(path: string, reader: string, headers: Record<string, string> = {}) {
  return handle(
    new Request(new URL(path, 'https://library.test'), { headers: { Cookie: `reader=${reader}`, ...headers } }),
  )
}

async function builtCode(environment: 'rsc' | 'ssr' | 'client') {
  const output = join(directory, environment)
  const scripts = (await readdir(output, { recursive: true })).filter((file) => file.endsWith('.js'))

  return (await Promise.all(scripts.map((file) => readFile(join(output, file), 'utf8')))).join('\n')
}

describe('a query whose implementation only the server has', () => {
  test('ships its shared endpoint to the browser, and only the RSC build has the implementation', async () => {
    expect(await builtCode('rsc')).toMatch(implementationOnly)

    for (const environment of ['ssr', 'client'] as const) {
      expect(await builtCode(environment)).not.toMatch(implementationOnly)
    }

    expect(await builtCode('client')).toContain('runs only on the server.')
  })

  test('renders a document with the result that the loader’s query found for the request’s reader', async () => {
    const html = await readDocument(await request('/books/alpha', 'Ada'))()

    expect(markup(html)).toContain('<p id="book">Alpha for Ada, lookup 1</p>')
    expect(markup(html)).toContain('<p id="book-error">No error</p>')
    expect(html).not.toMatch(implementationOnly)
  })

  test('delivers the entry in a navigation’s Flight response', async () => {
    const flight = await (await request('/books/beta', 'Grace', { Accept: 'text/x-component' })).text()

    expect(flight).toContain('getBook(\\"beta\\")')
    expect(flight).toContain('"reader":"Grace"')
    expect(flight).not.toMatch(implementationOnly)
  })

  test('runs a browser-loaded card’s lookup with the shelf of the card’s own request', async () => {
    const flight = await (
      await request('/cards', 'Hedy', {
        Accept: 'text/x-component',
        'X-Waypoint-Component': encodeURIComponent('components/BookCard.tsx'),
        'X-Waypoint-Component-Props': encodeURIComponent(JSON.stringify({ id: 'beta' })),
      })
    ).text()

    expect(flight).toContain('getBook(\\"beta\\")')
    expect(flight).toContain('"id":"beta","title":"Beta","reader":"Hedy"')
    expect(flight).not.toMatch(implementationOnly)
  })

  test('uses each request’s own shelf when requests overlap', async () => {
    const [ada, grace] = await Promise.all([request('/books/gamma', 'Ada'), request('/books/gamma', 'Grace')])

    expect(markup(await readDocument(ada)())).toContain('Gamma for Ada')
    expect(markup(await readDocument(grace)())).toContain('Gamma for Grace')
  })

  test('shows an error that the implementation threw only as Waypoint’s message, and the server logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const html = await readDocument(await request('/broken', 'Ada'))()

      expect(markup(html)).toContain('<p id="broken">Unable to complete this request.</p>')
      expect(markup(html)).toContain(
        '<p id="selected">{&quot;message&quot;:&quot;Unable to complete this request.&quot;}</p>',
      )
      expect(html).not.toMatch(implementationOnly)

      const flight = await (await request('/broken', 'Ada', { Accept: 'text/x-component' })).text()
      expect(flight).toContain('Unable to complete this request.')
      expect(flight).not.toMatch(implementationOnly)

      expect(log.mock.calls.flat()).toContainEqual(
        expect.objectContaining({ message: expect.stringMatching(/hunter2/) }),
      )
    } finally {
      log.mockRestore()
    }
  })
})
