import type { ReactNode } from 'react'

import type { RequestMiddleware } from '../../src'

import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { defineRoutes, index, layout, response, route } from '../../src'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred, readDocument } from '../helpers/async'

/** Failed loaders are logged. Keep the test output quiet, and let a test check what was logged. */
function silenceErrors() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

let report: ReturnType<typeof silenceErrors>

beforeEach(() => {
  report = silenceErrors()
})

afterEach(() => {
  report.mockRestore()
})

/** A layout that renders its child route. */
const shell = {
  default: ({ children }: { children: ReactNode }) => createElement('main', null, children),
}

function get(path: string, init?: RequestInit) {
  return new Request(new URL(path, 'https://example.com'), init)
}

describe('response()', () => {
  test('renders the route with the status and headers that an asynchronous loader chose', async () => {
    let viewed: unknown
    const handle = createDocumentHandler(defineRoutes([layout('shell', [route('projects/:id', 'project')])]), {
      shell,
      project: {
        async loader({ params }) {
          await setImmediate()

          return response(
            { project: null, id: params.id },
            {
              status: 404,
              headers: [
                ['Set-Cookie', 'session=secret-token; HttpOnly; Path=/'],
                ['Set-Cookie', 'theme=dark; Path=/'],
                ['Cache-Control', 'private, max-age=60'],
                ['X-Frame-Options', 'DENY'],
              ],
            },
          )
        },
        default({ data, loaderData }) {
          viewed = loaderData
          return createElement('h1', null, data.project === null ? `No project named ${String(data.id)}` : 'Project')
        },
      },
    })

    const page = await handle(get('/projects/missing'))
    const html = await page.text()

    expect(page.status).toBe(404)
    expect(page.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(page.headers.getSetCookie()).toEqual(['session=secret-token; HttpOnly; Path=/', 'theme=dark; Path=/'])
    expect(page.headers.get('Cache-Control')).toBe('private, max-age=60')
    expect(page.headers.get('X-Frame-Options')).toBe('DENY')
    expect(html).toContain('<main><h1>No project named missing</h1></main>')
    expect(html).not.toContain('secret-token')
    expect(viewed).toEqual({ project: null, id: 'missing' })
  })

  test('waits for the top-level result but not for the deferred fields inside it', async () => {
    const activity = deferred<string>()
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () => response({ title: 'Home', activity: activity.promise }, { status: 202 }),
        Pending: () => createElement('p', null, 'Loading activity'),
        default: ({ data }) => createElement('h1', null, `${data.title}: ${data.activity}`),
      },
    })

    const page = await handle(get('/'))
    const read = readDocument(page)

    expect(page.status).toBe(202)
    expect(await read('Loading activity')).toContain('Loading activity')

    activity.resolve('Busy')
    expect(await read('Busy')).toContain('Home: Busy')
  })

  test('starts every loader together and streams their deferred fields once the response commits', async () => {
    const layoutWork = deferred<void>()
    const feed = deferred<string>()
    const feedLoader = vi.fn(() => ({ feed: feed.promise }))

    const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
      shell: {
        async loader() {
          await layoutWork.promise
          return response({}, { headers: { 'X-Shell': 'ready' } })
        },
        default: shell.default,
      },
      home: {
        loader: feedLoader,
        Pending: () => createElement('p', null, 'Loading feed'),
        default: ({ data }) => createElement('h1', null, data.feed),
      },
    })

    const pending = handle(get('/'))
    await setImmediate()

    // Both loaders started together, and the response is still waiting for the layout.
    expect(feedLoader).toHaveBeenCalledOnce()
    layoutWork.resolve()

    const page = await pending
    const read = readDocument(page)

    expect(page.headers.get('X-Shell')).toBe('ready')
    expect(await read('Loading feed')).toContain('Loading feed')

    feed.resolve('All caught up')
    expect(await read('All caught up')).toContain('<h1>All caught up</h1>')
  })

  test('takes the deepest status, with its own status text, and merges headers from the root down', async () => {
    const handle = createDocumentHandler(
      defineRoutes([layout('shell', [layout('section', [route('reports/:id', 'report')])])]),
      {
        shell: {
          loader: () =>
            response(
              {},
              {
                status: 503,
                statusText: 'Shell Unavailable',
                headers: [
                  ['Set-Cookie', 'shell=1'],
                  ['Cache-Control', 'public, max-age=600'],
                  ['Vary', 'Cookie'],
                  ['X-Owner', 'shell'],
                ],
              },
            ),
          default: shell.default,
        },
        section: {
          // A route between them that chose nothing doesn't change the answer.
          default: shell.default,
        },
        report: {
          async loader() {
            return response(
              { processing: true },
              {
                status: 202,
                headers: [
                  ['Set-Cookie', 'report=1'],
                  ['Cache-Control', 'no-cache'],
                  ['Vary', 'accept-language, cookie'],
                ],
              },
            )
          },
          default: ({ data }) => createElement('p', null, data.processing ? 'Processing' : 'Done'),
        },
      },
    )

    const page = await handle(get('/reports/q3'))

    expect(page.status).toBe(202)
    expect(page.statusText).toBe('')
    expect(page.headers.getSetCookie()).toEqual(['shell=1', 'report=1'])
    expect(page.headers.get('Cache-Control')).toBe('no-cache')
    expect(page.headers.get('Vary')).toBe('Cookie, accept-language')
    expect(page.headers.get('X-Owner')).toBe('shell')
    expect(await page.text()).toContain('Processing')
  })

  test('a reused file contributes its response metadata only at its first occurrence', async () => {
    const routes = defineRoutes([layout('shared', [layout('section', [index('shared')])])])
    const handle = createDocumentHandler(routes, {
      shared: {
        loader: () => response({}, { status: 202, headers: { 'Set-Cookie': 'shared=1' } }),
        default: shell.default,
      },
      section: {
        loader: () => response({}, { status: 203, headers: { 'Set-Cookie': 'section=1' } }),
        default: shell.default,
      },
    })

    const page = await handle(get('/'))
    expect(page.status).toBe(203)
    expect(page.headers.getSetCookie()).toEqual(['shared=1', 'section=1'])
    await page.body?.cancel()
  })

  test('applies a child route’s answer even when its layout doesn’t render the child', async () => {
    const handle = createDocumentHandler(defineRoutes([layout('shell', [route('archive', 'archive')])]), {
      shell: {
        default: () => createElement('p', null, 'The archive is closed'),
      },
      archive: {
        loader: () => response({}, { status: 410, headers: { 'Set-Cookie': 'archive=seen' } }),
        default: () => createElement('p', null, 'Archive'),
      },
    })

    const page = await handle(get('/archive'))

    expect(page.status).toBe(410)
    expect(page.headers.getSetCookie()).toEqual(['archive=seen'])
    expect(await page.text()).toContain('The archive is closed')
  })

  test('lets middleware change the response the loaders chose', async () => {
    const seen: [number, string | null][] = []
    const middleware: RequestMiddleware[] = [
      async (_args, next) => {
        const page = await next()
        seen.push([page.status, page.headers.get('X-Route')])

        page.headers.set('X-Route', 'middleware')
        page.headers.append('Set-Cookie', 'middleware=1')
      },
    ]

    const handle = createDocumentHandler(
      defineRoutes([index('home')]),
      {
        home: {
          loader: () =>
            response(
              {},
              {
                status: 201,
                headers: { 'X-Route': 'home', 'Set-Cookie': 'home=1' },
              },
            ),
          default: () => createElement('h1', null, 'Home'),
        },
      },
      createDefaultStore,
      middleware,
    )

    const page = await handle(get('/'))

    expect(seen).toEqual([[201, 'home']])
    expect(page.status).toBe(201)
    expect(page.headers.get('X-Route')).toBe('middleware')
    expect(page.headers.getSetCookie()).toEqual(['home=1', 'middleware=1'])
  })

  test('keeps the routes’ cookies on the 500 page when rendering fails, but not their cache policy', async () => {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () =>
          response(
            {},
            {
              headers: {
                'Set-Cookie': 'session=renewed',
                'Cache-Control': 'public, max-age=60',
              },
            },
          ),
        default() {
          throw new Error('The view broke.')
        },
      },
    })

    const page = await handle(get('/'))

    expect(page.status).toBe(500)
    expect(page.headers.getSetCookie()).toEqual(['session=renewed'])
    expect(page.headers.get('Cache-Control')).toBe('no-store')
  })

  test.each([
    ['Content-Type', 'text/plain'],
    ['Content-Length', '10'],
    ['ETag', '"v1"'],
  ])('fails a loader that sets %s, which describes the body Waypoint renders', async (name, value) => {
    const render = vi.fn(() => null)
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () => response({}, { headers: { [name]: value } }),
        default: render,
      },
    })

    const page = await handle(get('/'))

    expect(page.status).toBe(500)
    expect(render).not.toHaveBeenCalled()
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('home'),
      expect.objectContaining({
        message: expect.stringContaining(`can't set ${name.toLowerCase()}`),
      }),
    )
  })

  test('fails a loader whose status text isn’t valid', async () => {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () => response({}, { status: 404, statusText: 'Not\nFound' }),
        default: () => null,
      },
    })

    expect((await handle(get('/'))).status).toBe(500)
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('home'),
      expect.objectContaining({
        message: expect.stringContaining('invalid options to response()'),
      }),
    )
  })

  test.each([404, 'not_found'] as const)('status %s preserves getter-backed response options', async (status) => {
    class Options {
      readonly status = status
      #headers = new Headers({ 'Set-Cookie': 'session=renewed; HttpOnly' })
      #statusText = 'Missing report'

      get headers() {
        return this.#headers
      }

      get statusText() {
        return this.#statusText
      }
    }

    const options = Object.freeze(new Options())
    const handle = createDocumentHandler(defineRoutes([index('report')]), {
      report: { loader: () => response({}, options), default: () => 'Report unavailable' },
    })

    const page = await handle(get('/'))
    expect(page.status).toBe(404)
    expect(page.statusText).toBe('Missing report')
    expect(page.headers.getSetCookie()).toEqual(['session=renewed; HttpOnly'])
    expect(await page.text()).toContain('Report unavailable')
    expect(options.status).toBe(status)
  })

  test.each([
    [201, 'created'],
    [203, 'non_authoritative_information'],
    [404, 'not_found'],
    [413, 'content_too_large'],
    [422, 'unprocessable_content'],
    [511, 'network_authentication_required'],
  ] as const)('status %i and %s produce the same loader response', async (code, name) => {
    for (const status of [name, code]) {
      const handle = createDocumentHandler(defineRoutes([index('page')]), {
        page: {
          loader: () =>
            response(
              { issues: ['Visible loader data'] },
              { status, statusText: 'Custom', headers: { 'Set-Cookie': 'a=1' } },
            ),
          default: ({ data }) => createElement('p', null, data.issues),
        },
      })

      const page = await handle(get('/'))
      expect(page.status).toBe(code)
      expect(page.statusText).toBe('Custom')
      expect(page.headers.getSetCookie()).toEqual(['a=1'])
      expect(await page.text()).toContain('Visible loader data')
    }
  })

  test.each([
    'missing',
    '404',
    'constructor',
    '__proto__',
    'payload_too_large',
    'unprocessable_entity',
    'bandwidth_limit_exceeded',
    'not_extended',
  ])('rejects unknown or obsolete status %s', (status) => {
    // @ts-expect-error A JavaScript caller can supply an arbitrary string.
    expect(() => response({}, { status })).toThrow(/Unknown HTTP status/)
  })

  test.each([
    100,
    204,
    205,
    206,
    301,
    303,
    304,
    600,
    404.5,
    'continue',
    'no_content',
    'reset_content',
    'partial_content',
    'moved_permanently',
    'not_modified',
  ] as const)('rejects status %s, which a rendered page can’t use', (status) => {
    expect(() => response({}, { status })).toThrow(/can't render a page/)
  })

  test.each([200, 201, 202, 404, 422, 503])('accepts status %s', (status) => {
    expect(() => response({}, { status })).not.toThrow()
  })

  test('rejects data that isn’t a plain record', () => {
    // @ts-expect-error A loader record is an object of fields.
    expect(() => response(['field'])).toThrow(TypeError)
  })

  test('keeps its options out of JSON, so a result that reaches JSON never shows its headers', () => {
    const wrapped = response({ ok: true }, { headers: { 'Set-Cookie': 'session=secret-token; HttpOnly' } })

    expect(JSON.stringify(wrapped)).toBe('{}')
  })
})

describe('a native Response from a loader', () => {
  test.each([
    ['returned', 'return'],
    ['thrown', 'throw'],
  ] as const)('answers in place of the page when %s', async (_description, how) => {
    const render = vi.fn(() => null)
    const handle = createDocumentHandler(defineRoutes([layout('shell', [route('projects/:id', 'project')])]), {
      shell,
      project: {
        async loader() {
          await setImmediate()

          const answer = new Response('Project not found', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain',
              'X-Reason': 'missing',
            },
          })
          if (how === 'throw') throw answer
          return answer
        },
        default: render,
      },
    })

    const answer = await handle(get('/projects/missing'))

    expect(answer.status).toBe(404)
    expect(answer.headers.get('Content-Type')).toBe('text/plain')
    expect(answer.headers.get('X-Reason')).toBe('missing')
    expect(await answer.text()).toBe('Project not found')
    expect(render).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  })

  test('redirects with Response.redirect(), whose headers are immutable', async () => {
    const handle = createDocumentHandler(defineRoutes([layout('shell', [route('sign-in', 'signIn')])]), {
      shell: {
        loader: () => response({}, { headers: { 'Set-Cookie': 'visit=1' } }),
        default: shell.default,
      },
      signIn: {
        loader: ({ request }) => Response.redirect(new URL('/notes', request.url), 303),
        default: () => null,
      },
    })

    const answer = await handle(get('/sign-in'))

    expect(answer.status).toBe(303)
    expect(answer.headers.get('Location')).toBe('https://example.com/notes')
    expect(answer.headers.getSetCookie()).toEqual(['visit=1'])
  })

  test('sends the cookies of the routes above it first, so its own cookies take effect', async () => {
    const handle = createDocumentHandler(
      defineRoutes([layout('shell', [layout('account', [route('sign-out', 'signOut')])])]),
      {
        shell: {
          loader: () => response({}, { headers: { 'Set-Cookie': 'session=renewed; HttpOnly' } }),
          default: shell.default,
        },
        account: {
          loader: () =>
            new Response(null, {
              status: 303,
              headers: {
                Location: '/',
                'Set-Cookie': 'session=; Max-Age=0; HttpOnly',
              },
            }),
          default: shell.default,
        },
        signOut: {
          loader: () => response({}, { headers: { 'Set-Cookie': 'child=1' } }),
          default: () => null,
        },
      },
    )

    const answer = await handle(get('/sign-out'))

    expect(answer.status).toBe(303)
    // The route below the answering one never renders, so its cookie isn't sent.
    expect(answer.headers.getSetCookie()).toEqual(['session=renewed; HttpOnly', 'session=; Max-Age=0; HttpOnly'])
  })

  test('wins for the outermost answering route, even when a deeper one settles first', async () => {
    const outer = deferred<void>()
    const cancelDeeperBody = vi.fn()
    const deeperBody = new ReadableStream<Uint8Array>({ cancel: cancelDeeperBody })

    const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
      shell: {
        async loader() {
          await outer.promise
          throw new Response('Shell answer', { status: 403 })
        },
        default: shell.default,
      },
      home: {
        loader: () => new Response(deeperBody, { status: 404 }),
        default: () => null,
      },
    })

    const pending = handle(get('/'))
    await setImmediate()
    outer.resolve()

    const answer = await pending

    expect(answer.status).toBe(403)
    expect(await answer.text()).toBe('Shell answer')
    // Nothing sends the deeper Response, so its body is released.
    await vi.waitFor(() => expect(cancelDeeperBody).toHaveBeenCalled())
  })

  test('doesn’t wait for deeper loaders once an outer route answers', async () => {
    const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
      shell: {
        loader: () => new Response('Shell answer', { status: 401 }),
        default: shell.default,
      },
      home: {
        loader: () => new Promise<never>(() => {}),
        default: () => null,
      },
    })

    const answer = await handle(get('/'))

    expect(answer.status).toBe(401)
  })

  test('doesn’t log the failure of a deeper loader once an outer route answers', async () => {
    const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
      shell: {
        loader: async () => new Response('Shell answer', { status: 401 }),
        default: shell.default,
      },
      home: {
        loader() {
          throw new Error('Signed out')
        },
        default: () => null,
      },
    })

    expect((await handle(get('/'))).status).toBe(401)
    expect(report).not.toHaveBeenCalled()
  })

  test('still answers for a deeper route when a route above it failed without an ErrorBoundary', async () => {
    const failure = new Error('The session store is unavailable')
    const handle = createDocumentHandler(defineRoutes([layout('shell', [route('sign-in', 'signIn')])]), {
      shell: {
        async loader() {
          throw failure
        },
        default: shell.default,
      },
      signIn: {
        loader: ({ request }) => Response.redirect(new URL('/notes', request.url), 303),
        default: () => null,
      },
    })

    const answer = await handle(get('/sign-in'))

    expect(answer.status).toBe(303)
    expect(answer.headers.get('Location')).toBe('https://example.com/notes')
    expect(report).toHaveBeenCalledExactlyOnceWith('Module "shell" failed.', failure)
  })

  test('ends the page’s work, including the other loaders’, when its body ends', async () => {
    let sibling: AbortSignal | undefined
    const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
      shell: {
        loader({ request }) {
          sibling = request.signal
          return { feed: new Promise<string>(() => {}) }
        },
        default: shell.default,
      },
      home: {
        loader: () => new Response('Moved on', { status: 404 }),
        default: () => null,
      },
    })

    const answer = await handle(get('/'))

    expect(sibling?.aborted).toBe(false)
    expect(await answer.text()).toBe('Moved on')
    expect(sibling?.aborted).toBe(true)
  })

  test('lets middleware replace a loader’s Response', async () => {
    const handle = createDocumentHandler(
      defineRoutes([index('home')]),
      {
        home: {
          loader: () => new Response('Loader', { status: 404 }),
          default: () => null,
        },
      },
      createDefaultStore,
      [
        async (_args, next) => {
          const answer = await next()
          await answer.body?.cancel()
          return new Response(`Middleware saw ${answer.status}`, {
            status: 410,
          })
        },
      ],
    )

    const answer = await handle(get('/'))

    expect(answer.status).toBe(410)
    expect(await answer.text()).toBe('Middleware saw 404')
  })
})

test('a thrown response() fails the loader, because only a native Response answers when thrown', async () => {
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader() {
        throw response({ project: null }, { status: 404 })
      },
      default: () => null,
    },
  })

  expect((await handle(get('/'))).status).toBe(500)
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining('home'),
    expect.objectContaining({
      message: expect.stringContaining('Return it instead'),
    }),
  )
})

test('a failed loader keeps the explicit 202 chosen by its enclosing layout', async () => {
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
    shell: {
      loader: () => response({}, { status: 202, headers: { 'Set-Cookie': 'shell=1' } }),
      ErrorBoundary: () => createElement('p', null, 'Home failed'),
      default: shell.default,
    },
    home: {
      async loader() {
        throw new Error('Database unavailable')
      },
      default: () => null,
    },
  })

  const page = await handle(get('/'))

  expect(page.status).toBe(202)
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect(page.headers.getSetCookie()).toEqual(['shell=1'])
  expect(await page.text()).toContain('Home failed')
})

describe('a loader failure that an ErrorBoundary shows', () => {
  test.each(['GET', 'HEAD'])(
    '%s keeps a shared loader failure unowned when only its inner occurrence has a boundary',
    async (method) => {
      const failure = new Error('Shared loader failed')
      const loader = vi.fn(() => {
        throw failure
      })
      const routes = defineRoutes([layout('shared', [layout('section', [index('shared')])])])
      const handle = createDocumentHandler(routes, {
        shared: { loader, default: shell.default },
        section: { ErrorBoundary: () => createElement('p', null, 'Section unavailable'), default: shell.default },
      })

      const page = await handle(get('/', { method }))
      expect(page.status).toBe(500)
      expect(await page.text()).not.toContain('Section unavailable')
      expect(loader).toHaveBeenCalledOnce()
      expect(report).toHaveBeenCalledExactlyOnceWith('Module "shared" failed.', failure)
    },
  )

  test.each(['GET', 'HEAD'])('%s honors a deeper explicit 200 even below a failed layout', async (method) => {
    const sectionError = vi.fn(() => createElement('p', null, 'Section unavailable'))
    const routes = defineRoutes([layout('shell', [layout('section', [index('page')])])])
    const handle = createDocumentHandler(routes, {
      shell: {
        loader: () => response({}, { status: 202, headers: { 'Set-Cookie': 'shell=1' } }),
        ErrorBoundary: () => createElement('p', null, 'Shell unavailable'),
        default: shell.default,
      },
      section: {
        loader() {
          throw new Error('Section failed')
        },
        ErrorBoundary: sectionError,
        default: shell.default,
      },
      page: {
        loader: () => response({}, { status: 200, headers: { 'Set-Cookie': 'page=1' } }),
        default: () => null,
      },
    })

    const answer = await handle(get('/', { method }))

    expect(answer.status).toBe(200)
    expect(answer.headers.getSetCookie()).toEqual(['shell=1', 'page=1'])
    expect(answer.headers.get('Cache-Control')).toBe('no-store')

    if (method === 'HEAD') {
      expect(answer.body).toBeNull()
      expect(sectionError).not.toHaveBeenCalled()
    } else {
      expect(await answer.text()).toContain('<main><p>Section unavailable</p></main>')
    }
  })

  /**
   * The layout chooses a cache policy for browsers and CDNs, renews the session and sets a security header. Each
   * route's loader fails at one URL, and each route has an ErrorBoundary that shows its failure.
   */
  function reportsApp() {
    return createDocumentHandler(defineRoutes([layout('shell', [route('reports/:id', 'report')])]), {
      shell: {
        loader({ params }) {
          if (params.id === 'offline') throw new Error('Session service unavailable')

          return response(
            {},
            {
              headers: [
                ['Set-Cookie', 'session=renewed; HttpOnly'],
                ['Cache-Control', 'public, max-age=300'],
                ['CDN-Cache-Control', 'max-age=600'],
                ['Surrogate-Control', 'max-age=600'],
                ['Expires', 'Thu, 01 Jan 2099 00:00:00 GMT'],
                ['X-Frame-Options', 'DENY'],
                ['Vary', 'Cookie'],
              ],
            },
          )
        },
        ErrorBoundary: () => createElement('p', null, 'Reports are unavailable.'),
        default: shell.default,
      },
      report: {
        loader({ params }) {
          if (params.id === 'broken') throw new Error('Report service unavailable')

          return response(
            { id: params.id },
            {
              headers: [
                ['Cache-Control', 'public, max-age=60'],
                ['Cloudflare-CDN-Cache-Control', 'max-age=60'],
              ],
            },
          )
        },
        ErrorBoundary: () => createElement('p', null, 'This report is unavailable.'),
        default: ({ data }) => createElement('h1', null, `Report ${data.id}`),
      },
    })
  }

  test.each(['GET', 'HEAD'])(
    '%s defaults to 500, drops the cache policy and keeps the other headers',
    async (method) => {
      const page = await reportsApp()(get('/reports/broken', { method }))

      expect(page.status).toBe(500)
      if (method === 'HEAD') expect(page.body).toBeNull()
      expect([...page.headers]).toEqual([
        ['cache-control', 'no-store'],
        ['content-type', 'text/html; charset=utf-8'],
        ['set-cookie', 'session=renewed; HttpOnly'],
        ['vary', 'Cookie'],
        ['x-frame-options', 'DENY'],
      ])
    },
  )

  test('a layout’s failure drops the cache policy of the routes below it', async () => {
    const page = await reportsApp()(get('/reports/offline'))

    expect(page.status).toBe(500)
    expect(page.headers.get('Cache-Control')).toBe('no-store')
    expect(page.headers.get('Cloudflare-CDN-Cache-Control')).toBeNull()
    expect(await page.text()).toContain('<body><p>Reports are unavailable.</p></body>')
  })

  test('the page shows the failure in the route’s ErrorBoundary', async () => {
    const page = await reportsApp()(get('/reports/broken'))

    expect(await page.text()).toContain('<main><p>This report is unavailable.</p></main>')
  })

  test('a page whose loaders succeed keeps every cache policy the routes chose', async () => {
    const page = await reportsApp()(get('/reports/q3'))

    expect(page.status).toBe(200)
    expect(page.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(page.headers.get('CDN-Cache-Control')).toBe('max-age=600')
    expect(page.headers.get('Cloudflare-CDN-Cache-Control')).toBe('max-age=60')
    expect(page.headers.get('Surrogate-Control')).toBe('max-age=600')
    expect(page.headers.get('Expires')).toBe('Thu, 01 Jan 2099 00:00:00 GMT')
    expect(await page.text()).toContain('<h1>Report q3</h1>')
  })
})

describe('HEAD', () => {
  test('runs the loaders, answers with their status and headers without rendering, then ends their work', async () => {
    const render = vi.fn(() => null)
    const loaderSignals: AbortSignal[] = []
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        async loader({ request }) {
          loaderSignals.push(request.signal)

          return response(
            { deferred: new Promise<never>(() => {}) },
            {
              status: 404,
              headers: [
                ['Set-Cookie', 'a=1'],
                ['Set-Cookie', 'b=2'],
              ],
            },
          )
        },
        default: render,
      },
    })

    const head = await handle(get('/', { method: 'HEAD' }))

    expect(head.status).toBe(404)
    expect(head.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(head.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(head.body).toBeNull()
    expect(render).not.toHaveBeenCalled()
    expect(loaderSignals).toHaveLength(1)
    expect(loaderSignals[0]?.aborted).toBe(true)
  })

  test('handles a deferred field that rejects after it has answered', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)

    try {
      const activity = deferred<string[]>()
      const handle = createDocumentHandler(defineRoutes([index('home')]), {
        home: {
          loader: () => response({ activity: activity.promise }, { status: 202 }),
          default: () => null,
        },
      })

      expect((await handle(get('/', { method: 'HEAD' }))).status).toBe(202)

      activity.reject(new Error('Activity failed'))
      await setImmediate()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  test('answers with a loader’s Response without its body', async () => {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () => Response.redirect('https://example.com/sign-in', 302),
        default: () => null,
      },
    })

    const head = await handle(get('/', { method: 'HEAD' }))

    expect(head.status).toBe(302)
    expect(head.headers.get('Location')).toBe('https://example.com/sign-in')
  })

  test('answers 500 when a loader fails and no ErrorBoundary can show it, as GET does', async () => {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader() {
          throw new Error('Database unavailable')
        },
        default: () => null,
      },
    })

    expect((await handle(get('/'))).status).toBe(500)
    expect((await handle(get('/', { method: 'HEAD' }))).status).toBe(500)
  })
})

test('a response() with invalid options still handles the rejection of its deferred fields', async () => {
  const unhandled = vi.fn()
  process.on('unhandledRejection', unhandled)

  try {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: () =>
          response(
            { activity: Promise.reject(new Error('Activity failed')) },
            { headers: { 'Content-Type': 'text/csv' } },
          ),
        default: () => null,
      },
    })

    expect((await handle(get('/'))).status).toBe(500)
    await setImmediate()
    expect(unhandled).not.toHaveBeenCalled()
  } finally {
    process.off('unhandledRejection', unhandled)
  }
})

test('a disconnect while the response waits for a loader cancels the loaders', async () => {
  const caller = new AbortController()
  let signal: AbortSignal | undefined
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader({ request }) {
        signal = request.signal
        return new Promise<never>(() => {})
      },
      default: () => null,
    },
  })

  const pending = handle(get('/', { signal: caller.signal }))
  await setImmediate()
  caller.abort()

  await expect(pending).rejects.toThrow()
  expect(signal?.aborted).toBe(true)
})

test('a disconnect cancels the body of a Response that a loader answers with after it', async () => {
  const caller = new AbortController()
  const answered = deferred<void>()
  const cancelBody = vi.fn()
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      async loader() {
        await answered.promise
        return new Response(new ReadableStream({ cancel: cancelBody }), { status: 404 })
      },
      default: () => null,
    },
  })

  const pending = handle(get('/', { signal: caller.signal }))
  await setImmediate()
  caller.abort()
  await expect(pending).rejects.toThrow()

  answered.resolve()
  await vi.waitFor(() => expect(cancelBody).toHaveBeenCalled())
})

test('middleware that answers without waiting for the page logs nothing about the abandoned page', async () => {
  const loaded = deferred<void>()
  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        async loader() {
          await loaded.promise
          return response({})
        },
        default: () => null,
      },
    },
    createDefaultStore,
    [
      (_args, next) => {
        void next()
        return new Response('Maintenance', { status: 503 })
      },
    ],
  )

  const answer = await handle(get('/'))
  expect(await answer.text()).toBe('Maintenance')

  loaded.resolve()
  await setImmediate()
  expect(report).not.toHaveBeenCalled()
})
