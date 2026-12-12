import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { RequestMiddleware } from '../../src'
import type { MiddlewareStep } from '../../src/server/middleware'
import type { RenderLifetime } from '../../src/server/request'

import { setTimeout as delay, setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { action, defineRoutes, index, layout, response as routeResponse, route } from '../../src'
import { serializeComponentInputs } from '../../src/modules/component-inputs'
import { componentLoaders } from '../../src/server/component-loaders'
import { runMiddleware } from '../../src/server/middleware'
import { createRequestHandler } from '../../src/server/request'
import { startRequest } from '../../src/server/request-lifetime'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

const request = (path: string, init?: RequestInit) => new Request(new URL(path, 'https://example.com'), init)
const render = async () => new Response('Rendered')

const redirectToSignIn: RequestMiddleware = ({ request }) => Response.redirect(new URL('/sign-in', request.url), 303)

function captureErrorLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

test('middleware runs from the application to the leaf route before any loader, then unwinds in reverse', async () => {
  const events: string[] = []
  const titles = { shell: deferred<string>(), project: deferred<string>() }

  const observe =
    (name: string): RequestMiddleware =>
    async (_args, next) => {
      events.push(`${name} before`)
      await next()
      events.push(`${name} after`)
    }

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [route('projects/:id', 'project')])]),
    {
      shell: {
        middleware: [observe('layout')],
        loader() {
          events.push('shell loader')
          return { title: titles.shell.promise }
        },
        default: ({ data, children }) => createElement('main', { title: data.title }, children),
      },
      project: {
        middleware: [observe('route 1'), observe('route 2')],
        loader() {
          events.push('project loader')
          return { title: titles.project.promise }
        },
        default: ({ data }) => createElement('h1', null, data.title),
      },
    },
    createDefaultStore,
    [observe('app 1'), observe('app 2')],
  )

  const responding = handle(request('/projects/alpha'))
  await vi.waitUntil(() => events.includes('project loader'))

  // Neither loader has finished, so both started together after the last middleware continued.
  expect(events).toEqual([
    'app 1 before',
    'app 2 before',
    'layout before',
    'route 1 before',
    'route 2 before',
    'shell loader',
    'project loader',
  ])

  titles.shell.resolve('Projects')
  titles.project.resolve('Alpha')
  const response = await responding

  expect(events.slice(7)).toEqual(['route 2 after', 'route 1 after', 'layout after', 'app 2 after', 'app 1 after'])
  expect(await response.text()).toContain('<main title="Projects"><h1>Alpha</h1></main>')
})

test('a repeated file runs its middleware once, and middleware shared by two files runs for each', async () => {
  const guard = vi.fn()
  const received: unknown[] = []
  const recordParams = ({ params }: { params: unknown }) => {
    received.push(params)
  }

  const handle = createDocumentHandler(defineRoutes([layout('project', [route(':id', 'project', [index('page')])])]), {
    project: {
      params: z.object({ id: z.coerce.number() }),
      middleware: [guard, recordParams],
      default: ({ children }) => children,
    },
    page: { middleware: [recordParams], default: () => 'ready' },
  })

  const response = await handle(request('/7'))

  expect(await response.text()).toContain('ready')
  expect(guard).toHaveBeenCalledOnce()
  expect(received).toEqual([{ id: 7 }, { id: '7' }])
})

test('route middleware waits for every matched schema and receives its own module’s parsed inputs', async () => {
  const pageValidation = deferred<StandardSchemaV1.Result<{ slug: string }>>()
  const validatePage = vi.fn(() => pageValidation.promise)
  const pageParams: StandardSchemaV1<unknown, { slug: string }> = {
    '~standard': { version: 1, vendor: 'test', validate: validatePage },
  }
  const received: [string, unknown][] = []

  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'page')])]), {
    shell: {
      params: z.object({ id: z.coerce.number() }),
      middleware: [
        ({ params }) => {
          received.push(['shell', params])
        },
      ],
      default: ({ children }) => children,
    },
    page: {
      params: pageParams,
      middleware: [
        ({ params }) => {
          received.push(['page', params])
        },
      ],
      default: () => 'ready',
    },
  })

  const responding = handle(request('/7'))
  await vi.waitUntil(() => validatePage.mock.calls.length > 0)

  // The shell's schema has finished, but its middleware waits for the page's schema too.
  await setImmediate()
  expect(received).toEqual([])

  pageValidation.resolve({ value: { slug: 'project-7' } })
  const response = await responding

  expect(await response.text()).toContain('ready')
  expect(received).toEqual([
    ['shell', { id: 7 }],
    ['page', { slug: 'project-7' }],
  ])
})

type Answer = { name: string; middleware: RequestMiddleware; status: number; location: string | null }

const answers: Answer[] = [
  { name: 'returns a 401', middleware: () => new Response(null, { status: 401 }), status: 401, location: null },
  {
    name: 'throws a redirect',
    middleware({ request }) {
      throw Response.redirect(new URL('/sign-in', request.url), 303)
    },
    status: 303,
    location: 'https://example.com/sign-in',
  },
]

test.each(answers)(
  'middleware that $name answers before the store, loaders or renderer start',
  async ({ middleware, status, location }) => {
    const createStore = vi.fn(createDefaultStore)
    const loader = vi.fn(() => ({}))
    const renderPage = vi.fn(render)
    const modules = { members: { middleware: [middleware], loader, default: () => null } }
    const handle = createRequestHandler({
      routes: defineRoutes([route('members', 'members')]),
      modules,
      createStore,
      render: renderPage,
    })

    const response = await handle(request('/members'))

    expect(response.status).toBe(status)
    expect(response.headers.get('Location')).toBe(location)
    expect(createStore).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
    expect(renderPage).not.toHaveBeenCalled()
  },
)

test('outer middleware can change the headers of a redirect that inner middleware returns', async () => {
  const handle = createDocumentHandler(
    defineRoutes([route('members', 'members')]),
    { members: { middleware: [redirectToSignIn], default: () => null } },
    createDefaultStore,
    [
      async (_args, next) => {
        const response = await next()
        response.headers.set('Cache-Control', 'private')
      },
    ],
  )

  const response = await handle(request('/members'))

  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('https://example.com/sign-in')
  expect(response.headers.get('Cache-Control')).toBe('private')
})

test('middleware that returns nothing continues, whether or not it called next()', async () => {
  const handle = createDocumentHandler(defineRoutes([route('members', 'members')]), {
    members: {
      middleware: [
        () => {},
        async (_args, next) => {
          await next()
        },
      ],
      loader: () => ({ title: 'Members' }),
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })

  const response = await handle(request('/members'))

  expect(response.status).toBe(200)
  expect(await response.text()).toContain('<h1>Members</h1>')
})

type Failure = {
  name: string
  middleware: (args: unknown, next: () => Promise<Response>) => unknown
  startsLoaders: boolean
}

const failures: Failure[] = [
  {
    name: 'throws before next()',
    middleware() {
      throw new Error('private session failure')
    },
    startsLoaders: false,
  },
  {
    name: 'throws after next()',
    async middleware(_args, next) {
      await next()
      throw new Error('private audit failure')
    },
    startsLoaders: true,
  },
  { name: 'returns a value that is not a Response', middleware: () => 'private denial', startsLoaders: false },
  { name: 'returns Response.error()', middleware: () => Response.error(), startsLoaders: false },
  {
    name: 'calls next() twice',
    async middleware(_args, next) {
      await next()
      await next()
    },
    startsLoaders: true,
  },
]

test.each(failures)('middleware that $name answers with a logged 500 page', async ({ middleware, startsLoaders }) => {
  const report = captureErrorLog()

  try {
    const loader = vi.fn(() => ({}))
    const modules = { page: { middleware: [middleware], loader, default: () => null } }
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules,
      createStore: createDefaultStore,
      render,
    })

    const response = await handle(request('/'))
    const html = await response.text()

    expect(response.status).toBe(500)
    expect(html).toContain('<h1>Internal Server Error</h1>')
    expect(html).not.toContain('private')
    expect(report).toHaveBeenCalledOnce()
    expect(loader).toHaveBeenCalledTimes(startsLoaders ? 1 : 0)
  } finally {
    report.mockRestore()
  }
})

test('next() resolves to a 500 page when downstream middleware throws', async () => {
  const report = captureErrorLog()

  try {
    const downstream: number[] = []
    const handle = createDocumentHandler(
      defineRoutes([index('home')]),
      {
        home: {
          middleware: [
            () => {
              throw new Error('private failure')
            },
          ],
          default: () => null,
        },
      },
      createDefaultStore,
      [
        async (_args, next) => {
          downstream.push((await next()).status)
        },
      ],
    )

    const response = await handle(request('/'))

    expect(downstream).toEqual([500])
    expect(response.status).toBe(500)
  } finally {
    report.mockRestore()
  }
})

test('returning the downstream response after reading its body answers with a logged 500 page', async () => {
  const report = captureErrorLog()

  try {
    const signals: AbortSignal[] = []
    const loader = vi.fn(({ request }: { request: Request }) => {
      signals.push(request.signal)
      return {}
    })
    const modules = { page: { loader, default: () => null } }
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules,
      createStore: createDefaultStore,
      render,
      middleware: [
        async (_args, next) => {
          const response = await next()
          await response.text()
          return response
        },
      ],
    })

    const response = await handle(request('/'))
    expect(response.status).toBe(500)
    expect(report).toHaveBeenCalledOnce()

    // The 500 page ends the loader's work like any other response.
    await response.text()
    expect(signals[0]!.aborted).toBe(true)
  } finally {
    report.mockRestore()
  }
})

test('HEAD runs middleware, then the loaders, and answers with the GET status and headers without a body', async () => {
  const createStore = vi.fn(createDefaultStore)
  const loader = vi.fn(() => ({}))
  const render = vi.fn(() => null)
  const visited: string[] = []

  const handle = createDocumentHandler(
    defineRoutes([route('members', 'members'), route('about', 'about')]),
    {
      members: { middleware: [redirectToSignIn], loader, default: render },
      about: { loader, default: render },
    },
    createStore,
    [
      ({ request }) => {
        visited.push(new URL(request.url).pathname)
      },
    ],
  )

  const redirected = await handle(request('/members', { method: 'HEAD' }))
  expect(redirected.status).toBe(303)
  expect(redirected.headers.get('Location')).toBe('https://example.com/sign-in')
  expect(await redirected.text()).toBe('')
  expect(createStore).not.toHaveBeenCalled()
  expect(loader).not.toHaveBeenCalled()

  const allowed = await handle(request('/about', { method: 'HEAD' }))
  expect(allowed.status).toBe(200)
  expect(allowed.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
  expect(await allowed.text()).toBe('')
  expect(createStore).toHaveBeenCalledOnce()
  expect(loader).toHaveBeenCalledOnce()

  expect(visited).toEqual(['/members', '/about'])
  expect(render).not.toHaveBeenCalled()
})

test.each([
  ['an unmatched path', 404, '/missing'],
  ['a request with invalid route inputs', 400, '/projects/alpha'],
])('%s runs only application middleware, which observes the %i response', async (_, status, path) => {
  const observed: number[] = []
  const routeMiddleware = vi.fn()

  const handle = createDocumentHandler(
    defineRoutes([route('projects/:id', 'project')]),
    {
      project: {
        params: z.object({ id: z.string().regex(/^\d+$/) }),
        middleware: [routeMiddleware],
        default: () => null,
      },
    },
    createDefaultStore,
    [
      async (_args, next) => {
        observed.push((await next()).status)
      },
    ],
  )

  const response = await handle(request(path))

  expect(response.status).toBe(status)
  expect(observed).toEqual([status])
  expect(routeMiddleware).not.toHaveBeenCalled()
})

test('unsupported methods answer 405 after application middleware and before route middleware', async () => {
  const appMiddleware = vi.fn()
  const routeMiddleware = vi.fn()
  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    { home: { middleware: [routeMiddleware], default: () => null } },
    createDefaultStore,
    [appMiddleware],
  )

  const response = await handle(request('/', { method: 'POST' }))

  expect(response.status).toBe(405)
  expect(appMiddleware).toHaveBeenCalledOnce()
  expect(routeMiddleware).not.toHaveBeenCalled()
})

test.each(['OPTIONS', 'DELETE', 'POST', 'PUT'])('application middleware can own a %s endpoint', async (method) => {
  const routeMiddleware = vi.fn()
  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    { home: { middleware: [routeMiddleware], default: () => null } },
    createDefaultStore,
    [
      async ({ request }) => {
        expect(request.bodyUsed).toBe(false)
        return new Response(await request.text(), { status: 202, headers: { 'X-Endpoint': 'upload' } })
      },
    ],
  )
  const response = await handle(
    request('/', {
      method,
      headers: { 'X-Waypoint-Component': 'malformed', Origin: 'https://other.test' },
      body: 'application payload',
    }),
  )
  expect(response.status).toBe(202)
  expect(response.headers.get('X-Endpoint')).toBe('upload')
  expect(await response.text()).toBe('application payload')
  expect(routeMiddleware).not.toHaveBeenCalled()
})

test.each(['application/x-www-form-urlencoded', 'application/json'])(
  'an unmarked %s POST keeps an application endpoint’s method-preserving redirect',
  async (contentType) => {
    const loader = vi.fn()
    const handler = vi.fn()
    const handle = createDocumentHandler(
      defineRoutes([index('home')]),
      { home: { actions: { save: action({ handler }) }, loader, default: () => null } },
      createDefaultStore,
      [() => new Response('Moved', { status: 307, headers: { Location: '/new-upload', 'Cache-Control': 'private' } })],
    )
    const upload = request('/', { method: 'POST', headers: { 'Content-Type': contentType }, body: 'payload' })
    const response = await handle(upload)

    expect(response.status).toBe(307)
    expect(response.headers.get('Location')).toBe('/new-upload')
    expect(response.headers.has('X-Waypoint-Redirect')).toBe(false)
    expect(response.headers.get('Cache-Control')).toBe('private')
    expect(await response.text()).toBe('Moved')
    expect(upload.bodyUsed).toBe(false)
    expect(loader).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
  },
)

test('a custom endpoint can answer a CORS preflight before method validation', async () => {
  const handle = createDocumentHandler([], {}, createDefaultStore, [
    ({ request }) => {
      if (request.method === 'OPTIONS' && request.headers.get('Origin') === 'https://client.test') {
        return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Methods': 'PUT' } })
      }
    },
  ])
  const response = await handle(
    request('/upload', {
      method: 'OPTIONS',
      headers: { Origin: 'https://client.test', 'Access-Control-Request-Method': 'PUT' },
    }),
  )
  expect(response.status).toBe(204)
  expect(response.headers.get('Access-Control-Allow-Methods')).toBe('PUT')
})

test('a short circuit leaves an upload stream unread', async () => {
  const pull = vi.fn()
  const handle = createDocumentHandler([], {}, createDefaultStore, [() => new Response(null, { status: 401 })])
  const upload = request('/upload', {
    method: 'POST',
    duplex: 'half',
    body: new ReadableStream({ pull }, { highWaterMark: 0 }),
  })
  expect((await handle(upload)).status).toBe(401)
  expect(upload.bodyUsed).toBe(false)
  expect(pull).not.toHaveBeenCalled()
})

test('a disconnect while middleware waits rejects the request, and nothing after it runs', async () => {
  const session = deferred<Response>()
  const canceled = vi.fn()
  const laterMiddleware = vi.fn()
  const createStore = vi.fn(createDefaultStore)
  const loader = vi.fn(() => ({}))
  const disconnect = new AbortController()

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    { home: { middleware: [laterMiddleware], loader, default: () => null } },
    createStore,
    [() => session.promise, laterMiddleware],
  )

  const pending = handle(request('/', { signal: disconnect.signal }))
  disconnect.abort(new Error('Disconnected'))
  await expect(pending).rejects.toBe(disconnect.signal.reason)

  // The abandoned middleware answers late. Its body is canceled instead of sent.
  session.resolve(new Response(new ReadableStream({ cancel: canceled })))
  await vi.waitUntil(() => canceled.mock.calls.length > 0)

  expect(canceled).toHaveBeenCalledWith(disconnect.signal.reason)
  expect(laterMiddleware).not.toHaveBeenCalled()
  expect(createStore).not.toHaveBeenCalled()
  expect(loader).not.toHaveBeenCalled()
})

test('next() after a disconnect rejects with the abort reason and runs nothing', async () => {
  const session = deferred<void>()
  const lateNext = deferred<unknown>()
  const routeMiddleware = vi.fn()
  const loader = vi.fn(() => ({}))
  const disconnect = new AbortController()

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    { home: { middleware: [routeMiddleware], loader, default: () => null } },
    createDefaultStore,
    [
      async (_args, next) => {
        await session.promise
        lateNext.resolve(next().catch((error: unknown) => error))
      },
    ],
  )

  const pending = handle(request('/', { signal: disconnect.signal }))
  disconnect.abort(new Error('Disconnected'))
  await expect(pending).rejects.toBe(disconnect.signal.reason)

  session.resolve()

  await expect(lateNext.promise).resolves.toBe(disconnect.signal.reason)
  expect(routeMiddleware).not.toHaveBeenCalled()
  expect(loader).not.toHaveBeenCalled()
})

test('next() after the middleware returned rejects and runs nothing again', async () => {
  const keptNext = deferred<() => Promise<Response>>()
  const routeMiddleware = vi.fn()
  const createStore = vi.fn(createDefaultStore)
  const loader = vi.fn(() => ({}))

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    { home: { middleware: [routeMiddleware], loader, default: () => null } },
    createStore,
    [
      (_args, next) => {
        keptNext.resolve(next)
      },
    ],
  )

  await (await handle(request('/'))).text()
  const next = await keptNext.promise

  await expect(next()).rejects.toThrow('Middleware called next() after it returned.')
  expect(routeMiddleware).toHaveBeenCalledOnce()
  expect(createStore).toHaveBeenCalledOnce()
  expect(loader).toHaveBeenCalledOnce()
})

test('downstream that middleware abandoned starts no store, loaders or render after the response ends', async () => {
  const report = captureErrorLog()

  try {
    const signIn = deferred<void>()
    const abandoned = deferred<unknown>()
    const createStore = vi.fn(createDefaultStore)
    const loader = vi.fn(() => ({}))
    const renderPage = vi.fn(render)

    const modules = { page: { middleware: [() => signIn.promise], loader, default: () => null } }
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules,
      createStore,
      render: renderPage,
      middleware: [
        (_args, next) => {
          const downstream = next()
          abandoned.resolve(downstream)

          return Promise.race([downstream, setImmediate(new Response('Timed out', { status: 503 }))])
        },
      ],
    })

    const response = await handle(request('/'))
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('Timed out')

    // The route middleware continues only after the timeout page has ended.
    signIn.resolve()
    await abandoned.promise

    expect(createStore).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
    expect(renderPage).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  } finally {
    report.mockRestore()
  }
})

function streamedBody() {
  const canceled = vi.fn()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({
    start(started) {
      controller = started
    },
    cancel: canceled,
  })

  return {
    stream,
    canceled,
    write: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  }
}

/** A members page whose body the test writes, with the request signal its loader received. */
function streamedMembersPage(applicationMiddleware: RequestMiddleware[], routeMiddleware: RequestMiddleware[] = []) {
  const body = streamedBody()
  const loaderSignals: AbortSignal[] = []
  const modules = {
    members: {
      middleware: routeMiddleware,
      loader({ request }: { request: Request }) {
        loaderSignals.push(request.signal)
        return {}
      },
      default: () => null,
    },
  }

  const handle = createRequestHandler({
    routes: defineRoutes([route('members', 'members')]),
    modules,
    createStore: createDefaultStore,
    render: async () => new Response(body.stream, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    middleware: applicationMiddleware,
  })

  return { ...body, respond: () => handle(request('/members')), loaderSignal: () => loaderSignals[0]! }
}

type Replacement = { name: string; middleware: RequestMiddleware; status: number; text: string }

const replacements: Replacement[] = [
  {
    name: 'returns its own response',
    async middleware(_args, next) {
      await next()
      return new Response('Down for maintenance', { status: 503 })
    },
    status: 503,
    text: 'Down for maintenance',
  },
  {
    name: 'throws a Response',
    async middleware(_args, next) {
      await next()
      throw new Response('Sign in to see the members', { status: 401 })
    },
    status: 401,
    text: 'Sign in to see the members',
  },
]

test.each(replacements)(
  'middleware that $name after next() keeps the page until that response ends, then cancels it',
  async ({ middleware, status, text }) => {
    const page = streamedMembersPage([middleware])
    const response = await page.respond()

    // The replacement could still read the page body while it streams.
    await setImmediate()
    expect(page.canceled).not.toHaveBeenCalled()
    expect(page.loaderSignal().aborted).toBe(false)

    expect(response.status).toBe(status)
    expect(await response.text()).toBe(text)
    await vi.waitUntil(() => page.canceled.mock.calls.length > 0)
    expect(page.loaderSignal().aborted).toBe(true)
  },
)

const failuresAfterNext: RequestMiddleware[] = [
  async (_args, next) => {
    await next()
    throw new Error('private audit failure')
  },
  // @ts-expect-error Middleware must return a Response or nothing.
  async (_args, next) => {
    await next()
    return 'private denial'
  },
]

test.each(failuresAfterNext)(
  'a 500 page for middleware that fails after next() cancels the page right away',
  async (middleware) => {
    const report = captureErrorLog()

    try {
      const page = streamedMembersPage([middleware])
      const response = await page.respond()

      expect(response.status).toBe(500)
      await vi.waitUntil(() => page.canceled.mock.calls.length > 0)
      expect(page.loaderSignal().aborted).toBe(true)
    } finally {
      report.mockRestore()
    }
  },
)

test('middleware that answers without a body after next() cancels the page right away', async () => {
  const audit = deferred<void>()
  const page = streamedMembersPage([
    async (_args, next) => {
      await next()
      await audit.promise
    },
    async (_args, next) => {
      await next()
      return new Response(null, { status: 401 })
    },
  ])

  const pending = page.respond()
  await vi.waitUntil(() => page.canceled.mock.calls.length > 0)
  expect(page.loaderSignal().aborted).toBe(true)

  audit.resolve()
  expect((await pending).status).toBe(401)
})

test('a page that answers after middleware stopped waiting for it is canceled once the replacement ends', async () => {
  const signIn = deferred<void>()
  const notice = streamedBody()

  const page = streamedMembersPage(
    [(_args, next) => Promise.race([next(), setImmediate(new Response(notice.stream, { status: 503 }))])],
    [() => signIn.promise],
  )

  const response = await page.respond()
  expect(response.status).toBe(503)
  const text = response.text()
  notice.write('Back ')

  // Route middleware continues now, so the page starts and answers after the 503 was sent.
  signIn.resolve()
  await vi.waitUntil(() => page.loaderSignal())
  await setImmediate()
  expect(page.canceled).not.toHaveBeenCalled()

  notice.write('soon')
  notice.end()
  expect(await text).toBe('Back soon')
  await vi.waitUntil(() => page.canceled.mock.calls.length > 0)
  expect(page.loaderSignal().aborted).toBe(true)
  expect(notice.canceled).not.toHaveBeenCalled()
})

const setResponsePolicy: RequestMiddleware = async (_args, next) => {
  const { headers } = await next()

  headers.append('Set-Cookie', 'session=ada; HttpOnly')
  headers.append('Set-Cookie', 'theme=dark')
  headers.set('Vary', 'Cookie')
  headers.set('Content-Security-Policy', "default-src 'self'")
  headers.set('Cache-Control', 'private')
  headers.set('CDN-Cache-Control', 'max-age=60')
  headers.set('Surrogate-Control', 'max-age=60')
}

const failRendering = () => {
  throw new Error('private render failure')
}

const failLoading = () => {
  throw new Error('private loader failure')
}

const earlyFailures = [
  ['the page shell throws', { default: failRendering }],
  ['no route can present a loader failure', { loader: failLoading, default: () => null }],
] as const

test.each(earlyFailures)('when %s, the 500 page keeps middleware headers and stays out of caches', async (_, page) => {
  const report = captureErrorLog()

  try {
    const handle = createDocumentHandler(defineRoutes([index('page')]), { page }, createDefaultStore, [
      setResponsePolicy,
    ])

    const response = await handle(request('/'))

    expect(response.status).toBe(500)
    expect(await response.text()).toContain('<h1>Internal Server Error</h1>')
    expect(report).toHaveBeenCalledOnce()

    expect([...response.headers]).toEqual([
      ['cache-control', 'no-store'],
      ['content-security-policy', "default-src 'self'"],
      ['content-type', 'text/html; charset=utf-8'],
      ['set-cookie', 'session=ada; HttpOnly'],
      ['set-cookie', 'theme=dark'],
      ['vary', 'Cookie'],
    ])
  } finally {
    report.mockRestore()
  }
})

test('a rendering failure while middleware unwinds answers with a logged 500 page that keeps the middleware’s headers', async () => {
  const report = captureErrorLog()

  try {
    const lifetimes: RenderLifetime[] = []
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules: { page: { default: () => null } },
      createStore: createDefaultStore,
      render: async (_document, lifetime) => {
        lifetimes.push(lifetime)

        return new Response('<h1>Members</h1>', {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Language': 'en',
            'Content-Length': '16',
            ETag: '"members-1"',
          },
        })
      },
      middleware: [
        setResponsePolicy,
        async (_args, next) => {
          await next()
          lifetimes[0]!.onError(new Error('Rendering failed'))
        },
      ],
    })

    const response = await handle(request('/'))

    expect(response.status).toBe(500)
    expect(await response.text()).toContain('<h1>Internal Server Error</h1>')
    expect(report).toHaveBeenCalledOnce()

    // The body headers described the page that failed, and the middleware chose its cache policies for that page.
    expect([...response.headers]).toEqual([
      ['cache-control', 'no-store'],
      ['content-security-policy', "default-src 'self'"],
      ['content-type', 'text/html; charset=utf-8'],
      ['set-cookie', 'session=ada; HttpOnly'],
      ['set-cookie', 'theme=dark'],
      ['vary', 'Cookie'],
    ])
  } finally {
    report.mockRestore()
  }
})

test('a rendering failure before the page responds shows middleware the 500 page', async () => {
  const report = captureErrorLog()

  try {
    const statuses: number[] = []
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules: { page: { default: () => null } },
      createStore: createDefaultStore,
      render: async (_document, lifetime) => {
        lifetime.onError(new Error('Rendering failed'))
        return new Response('Rendered')
      },
      middleware: [
        setResponsePolicy,
        async (_args, next) => {
          statuses.push((await next()).status)
        },
      ],
    })

    const response = await handle(request('/'))

    expect(statuses).toEqual([500])
    expect(response.status).toBe(500)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('CDN-Cache-Control')).toBeNull()
    expect(report).toHaveBeenCalledOnce()
  } finally {
    report.mockRestore()
  }
})

test('a response that middleware returns in place of a failed page is delivered unchanged', async () => {
  const report = captureErrorLog()

  try {
    const lifetimes: RenderLifetime[] = []
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules: { page: { default: () => null } },
      createStore: createDefaultStore,
      render: async (_document, lifetime) => {
        lifetimes.push(lifetime)
        return new Response('Rendered')
      },
      middleware: [
        async (_args, next) => {
          await next()
          lifetimes[0]!.onError(new Error('Rendering failed'))

          return new Response('Down for maintenance', { status: 503, headers: { 'Retry-After': '60' } })
        },
      ],
    })

    const response = await handle(request('/'))

    expect(response.status).toBe(503)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(await response.text()).toBe('Down for maintenance')
    expect(report).toHaveBeenCalledOnce()
  } finally {
    report.mockRestore()
  }
})

test('a disconnect after next() cancels a downstream response that is never sent', async () => {
  const answered = deferred<void>()
  const audit = deferred<void>()
  const denial = streamedBody()
  const disconnect = new AbortController()

  const modules = {
    members: { middleware: [() => new Response(denial.stream, { status: 403 })], default: () => null },
  }
  const handle = createRequestHandler({
    routes: defineRoutes([route('members', 'members')]),
    modules,
    createStore: createDefaultStore,
    render,
    middleware: [
      async (_args, next) => {
        await next()
        answered.resolve()
        await audit.promise
      },
    ],
  })

  const pending = handle(request('/members', { signal: disconnect.signal }))
  await answered.promise
  disconnect.abort(new Error('Disconnected'))

  await expect(pending).rejects.toBe(disconnect.signal.reason)
  await vi.waitUntil(() => denial.canceled.mock.calls.length > 0)
})

const shout: RequestMiddleware = async (_args, next) => {
  const response = await next()
  const upperCase = new TransformStream<string, string>({
    transform: (text, controller) => controller.enqueue(text.toUpperCase()),
  })
  const text = response.body!.pipeThrough(new TextDecoderStream()).pipeThrough(upperCase)

  return new Response(text.pipeThrough(new TextEncoderStream()), response)
}

test('middleware that transforms the page body keeps the page and its loaders running until the body ends', async () => {
  const page = streamedMembersPage([shout])
  const response = await page.respond()
  const text = response.text()

  page.write('Members')
  await setImmediate()
  expect(page.loaderSignal().aborted).toBe(false)

  page.end()
  expect(await text).toBe('MEMBERS')
  expect(page.loaderSignal().aborted).toBe(true)
  expect(page.canceled).not.toHaveBeenCalled()
})

test('a rendering failure while middleware transforms the page body answers with a logged 500 page', async () => {
  const report = captureErrorLog()

  try {
    const lifetimes: RenderLifetime[] = []
    const page = streamedBody()
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules: { page: { default: () => null } },
      createStore: createDefaultStore,
      render: async (_document, lifetime) => {
        lifetimes.push(lifetime)
        return new Response(page.stream)
      },
      middleware: [
        async (_args, next) => {
          const response = await next()

          // The transform has started reading the page body. When the body fails, its pipe lets go of the body.
          await setImmediate()
          lifetimes[0]!.onError(new Error('Rendering failed'))
          await setImmediate()

          return response
        },
        shout,
      ],
    })

    const response = await handle(request('/'))

    expect(response.status).toBe(500)
    expect(await response.text()).toContain('<h1>Internal Server Error</h1>')
    expect(report).toHaveBeenCalledOnce()
  } finally {
    report.mockRestore()
  }
})

test.each([
  ['returns the downstream response', (response: Response) => response],
  ['copies the downstream response', (response: Response) => new Response(response.body, response)],
  ['returns a clone of the downstream response', (response: Response) => response.clone()],
])('middleware that %s after next() delivers the page', async (_, pass) => {
  const page = streamedMembersPage([async (_args, next) => pass(await next())])
  const response = await page.respond()
  const text = response.text()

  await setImmediate()
  expect(page.loaderSignal().aborted).toBe(false)

  page.write('Members')
  page.end()
  expect(await text).toBe('Members')
  expect(page.loaderSignal().aborted).toBe(true)
  expect(page.canceled).not.toHaveBeenCalled()
})

describe('middleware that chooses a cache policy after next()', () => {
  /** Let browsers and CDNs keep every successful response, as middleware might for a public site. */
  function publish(response: Response) {
    if (!response.ok) return response

    response.headers.set('Cache-Control', 'public, max-age=600')
    response.headers.set('CDN-Cache-Control', 'max-age=3600')
    response.headers.set('Surrogate-Control', 'max-age=3600')
    response.headers.set('Expires', 'Thu, 01 Jan 2099 00:00:00 GMT')

    return response
  }

  const publishPage: RequestMiddleware = async (_args, next) => {
    publish(await next())
  }

  /** Pass each chunk on. The generator starts reading the body only once the response it sends is read. */
  async function* relay(body: ReadableStream<Uint8Array>) {
    yield* body
  }

  const publishers: [string, RequestMiddleware][] = [
    ['changes its headers', publishPage],
    [
      'returns a copy',
      async (_args, next) => {
        const page = await next()
        return publish(new Response(page.body, page))
      },
    ],
    ['returns a clone', async (_args, next) => publish((await next()).clone())],
    [
      'transforms its body',
      async (_args, next) => {
        const page = await next()
        return publish(new Response(page.body?.pipeThrough(new TransformStream()), page))
      },
    ],
    [
      'relays its body through an async generator',
      async (_args, next) => {
        const page = await next()
        return publish(new Response(page.body && ReadableStream.from(relay(page.body)), page))
      },
    ],
  ]

  /** An explicit 200 keeps the failed page eligible for the middleware's success-only cache policy. */
  function failingPage(applicationMiddleware: RequestMiddleware[], routeMiddleware: RequestMiddleware[] = []) {
    const handle = createDocumentHandler(
      defineRoutes([layout('shell', [index('page')])]),
      {
        shell: { loader: () => routeResponse({}, { status: 200 }), default: ({ children }) => children },
        page: {
          middleware: routeMiddleware,
          loader: failLoading,
          ErrorBoundary: () => createElement('p', null, 'The page is unavailable.'),
          default: () => null,
        },
      },
      createDefaultStore,
      applicationMiddleware,
    )

    return async (init?: RequestInit) => {
      const report = captureErrorLog()

      try {
        return await handle(request('/', init))
      } finally {
        report.mockRestore()
      }
    }
  }

  function expectUnstored(response: Response) {
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('CDN-Cache-Control')).toBeNull()
    expect(response.headers.get('Surrogate-Control')).toBeNull()
    expect(response.headers.get('Expires')).toBeNull()
  }

  test.each(publishers)('can’t make a page that shows a loader’s failure storable when it %s', async (_, publisher) => {
    const response = await failingPage([publisher])()

    expect(response.status).toBe(200)
    expectUnstored(response)
    expect(await response.text()).toContain('<p>The page is unavailable.</p>')
  })

  test.each([
    ['application', 'GET'],
    ['application', 'HEAD'],
    ['route', 'GET'],
    ['route', 'HEAD'],
  ] as const)(
    '%s middleware can’t make a page that shows a loader’s failure storable for %s',
    async (owner, method) => {
      const page = owner === 'application' ? failingPage([publishPage]) : failingPage([], [publishPage])
      const response = await page({ method })

      expect(response.status).toBe(200)
      expectUnstored(response)
    },
  )

  test('keeps the other headers it sets on a page that shows a loader’s failure', async () => {
    const response = await failingPage([setResponsePolicy])()

    expect([...response.headers]).toEqual([
      ['cache-control', 'no-store'],
      ['content-security-policy', "default-src 'self'"],
      ['content-type', 'text/html; charset=utf-8'],
      ['set-cookie', 'session=ada; HttpOnly'],
      ['set-cookie', 'theme=dark'],
      ['vary', 'Cookie'],
    ])
  })

  test('can’t store a response it answers with in place of a page that shows a loader’s failure', async () => {
    const response = await failingPage([
      async (_args, next) => {
        await next()
        return new Response('Back soon', { headers: { 'Cache-Control': 'public, max-age=60' } })
      },
    ])()

    // Waypoint can't tell this response from the page in a new body, so it keeps both out of caches.
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.text()).toBe('Back soon')
  })

  test('decides the cache policy of a response it answers with without calling next()', async () => {
    const response = await failingPage([
      () => new Response('Back soon', { headers: { 'Cache-Control': 'public, max-age=60' } }),
    ])()

    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(await response.text()).toBe('Back soon')
  })

  test.each([true, false])(
    'applies the renderer’s explicit no-store requirement (%s) while merging and at delivery',
    async (protectedPage) => {
      const observed: Headers[] = []
      const modules = {
        page: {
          loader: () =>
            routeResponse(
              {},
              {
                headers: { 'Cache-Control': 'public, max-age=10', 'Surrogate-Control': 'max-age=300' },
              },
            ),
          default: () => null,
        },
      }
      const handle = createRequestHandler({
        routes: defineRoutes([index('page')]),
        modules,
        createStore: createDefaultStore,
        render: async (_page, lifetime) => {
          if (protectedPage) lifetime.requireNoStore()
          // A renderer header alone is an HTTP default that route metadata can override.
          return new Response('Representation', { headers: { 'Cache-Control': 'no-store' } })
        },
        middleware: [
          async (_args, next) => {
            const response = await next()
            observed.push(new Headers(response.headers))
            return publish(new Response(response.body, response))
          },
        ],
      })

      const answer = await handle(request('/'))
      expect(observed[0]?.get('Cache-Control')).toBe(protectedPage ? 'no-store' : 'public, max-age=10')
      expect(observed[0]?.get('Surrogate-Control')).toBe(protectedPage ? null : 'max-age=300')
      if (protectedPage) expectUnstored(answer)
      else expect(answer.headers.get('Cache-Control')).toBe('public, max-age=600')
      expect(await answer.text()).toBe('Representation')
    },
  )

  test('enforces the policy synchronously for a synchronous continuation', () => {
    const work = startRequest(request('/'), vi.fn())
    work.requireNoStore()

    const run = (response: Response) =>
      runMiddleware([], () => response, {
        disconnectSignal: work.disconnectSignal,
        passSignal: work.request.signal,
        report: work.report,
        applyCachePolicy: work.applyCachePolicy,
      })

    const mutable = new Response(null)
    expect(run(mutable)).toBe(mutable)
    expectUnstored(mutable)

    const redirect = Response.redirect('https://example.com/sign-in')
    const answer = run(redirect)
    if (!(answer instanceof Response)) throw new Error('Expected a synchronous redirect')

    expectUnstored(answer)
    expect(answer.headers.get('Location')).toBe(redirect.headers.get('Location'))
    expect(redirect.headers.has('Cache-Control')).toBe(false)
  })

  test.each([true, false])(
    'each outer next() sees the request’s cache policy (no-store required: %s)',
    async (protectedPage) => {
      const seen: { layer: string; headers: Headers; response: Response }[] = []

      function rewrite(layer: string, replace = false): RequestMiddleware {
        return async (_args, next) => {
          const response = await next()
          seen.push({ layer, headers: new Headers(response.headers), response })

          if (replace) return publish(new Response(response.body, response))
          publish(response)
        }
      }

      const handle = createRequestHandler({
        routes: defineRoutes([index('page')]),
        modules: { page: { default: () => null, middleware: [rewrite('outer route'), rewrite('inner route', true)] } },
        createStore: createDefaultStore,
        render: async (_page, lifetime) => {
          if (protectedPage) lifetime.requireNoStore()
          return new Response('Page', { headers: { 'Cache-Control': 'private' } })
        },
        middleware: [rewrite('outer application'), rewrite('inner application')],
      })

      const answer = await handle(request('/'))
      expect(seen.map((entry) => entry.layer)).toEqual([
        'inner route',
        'outer route',
        'inner application',
        'outer application',
      ])
      for (const { layer, headers } of seen) {
        const published = !protectedPage && layer !== 'inner route'
        expect(headers.get('Cache-Control'), layer).toBe(
          protectedPage ? 'no-store' : published ? 'public, max-age=600' : 'private',
        )
        expect(headers.get('CDN-Cache-Control'), layer).toBe(published ? 'max-age=3600' : null)
        expect(headers.get('Surrogate-Control'), layer).toBe(published ? 'max-age=3600' : null)
        expect(headers.has('Expires'), layer).toBe(published)
      }

      // Both outer layers edited the downstream response in place.
      expect(seen[2]!.response).toBe(seen[1]!.response)
      expect(seen[3]!.response).toBe(seen[2]!.response)
      if (protectedPage) expectUnstored(answer)
      else expect(answer.headers.get('Cache-Control')).toBe('public, max-age=600')
      expect(await answer.text()).toBe('Page')
    },
  )

  test('decides the cache policy of an HTML page', async () => {
    const handle = createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules: { page: { default: () => null } },
      createStore: createDefaultStore,
      render,
      middleware: [publishPage],
    })

    const response = await handle(request('/'))

    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    expect(response.headers.get('CDN-Cache-Control')).toBe('max-age=3600')
  })

  test('decides the cache policy of a loader’s Response, which answers in place of the page', async () => {
    const handle = createDocumentHandler(
      defineRoutes([index('page')]),
      {
        page: {
          loader: () => new Response('Report', { headers: { 'Cache-Control': 'no-store' } }),
          default: () => null,
        },
      },
      createDefaultStore,
      [publishPage],
    )

    const response = await handle(request('/'))

    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    expect(await response.text()).toBe('Report')
  })
})

async function* upperCase(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  for await (const chunk of body) yield encoder.encode(decoder.decode(chunk, { stream: true }).toUpperCase())
}

// The generator starts reading the page body only when the delivered response is read.
const lazyShout: RequestMiddleware = async (_args, next) => {
  const response = await next()
  return new Response(ReadableStream.from(upperCase(response.body!)), response)
}

test('middleware that transforms the page body once the response is delivered keeps the page', async () => {
  const page = streamedMembersPage([lazyShout])
  const response = await page.respond()
  const text = response.text()

  page.write('Members')
  page.end()
  expect(await text).toBe('MEMBERS')
  expect(page.canceled).not.toHaveBeenCalled()
})

test('middleware that sends its own content and reads the page body later keeps the page', async () => {
  const encoder = new TextEncoder()
  const page = streamedMembersPage([
    async (_args, next) => {
      const { body, headers } = await next()

      async function* framed() {
        yield encoder.encode('<main>')
        await delay(20)
        yield* body!
        yield encoder.encode('</main>')
      }

      return new Response(ReadableStream.from(framed()), { headers })
    },
  ])

  const response = await page.respond()
  const text = response.text()

  page.write('Members')
  page.end()
  expect(await text).toBe('<main>Members</main>')
  expect(page.canceled).not.toHaveBeenCalled()
})

test.each([
  [
    'calls next() without waiting for it',
    (session: Promise<void>): RequestMiddleware =>
      async (_args, next) => {
        await session
        void next()
      },
  ],
  [
    'waits for other work before returning the next() promise',
    (session: Promise<void>): RequestMiddleware =>
      async (_args, next) => {
        const response = next()
        await session
        return response
      },
  ],
])('a disconnect leaves no unhandled rejection when middleware %s', async (_, createMiddleware) => {
  const session = deferred<void>()
  const permissions = deferred<void>()
  const unhandled = vi.fn()
  const disconnect = new AbortController()

  process.on('unhandledRejection', unhandled)

  try {
    const handle = createDocumentHandler(
      defineRoutes([index('home')]),
      { home: { middleware: [() => permissions.promise], default: () => null } },
      createDefaultStore,
      [createMiddleware(session.promise)],
    )

    const pending = handle(request('/', { signal: disconnect.signal }))
    disconnect.abort(new Error('Disconnected'))
    await expect(pending).rejects.toBe(disconnect.signal.reason)

    // Node reports a rejection that is still unhandled when a task ends, so let the middleware finish in a later task.
    await setImmediate()
    session.resolve()
    permissions.resolve()
    await setImmediate()

    expect(unhandled).not.toHaveBeenCalled()
  } finally {
    process.off('unhandledRejection', unhandled)
  }
})

// A redirect has no body to send, so its response is finished as soon as the handler returns it.
test.each([
  ['a page', '/', false],
  ['an unmatched path', '/missing', false],
  ['a redirect', '/members', true],
])(
  'the request signal that middleware receives aborts once the response for %s is finished',
  async (_, path, bodiless) => {
    const signals: AbortSignal[] = []
    const handle = createDocumentHandler(
      defineRoutes([index('home'), route('members', 'members')]),
      {
        home: { default: () => 'Home' },
        members: { middleware: [redirectToSignIn], default: () => null },
      },
      createDefaultStore,
      [
        ({ request }) => {
          signals.push(request.signal)
        },
      ],
    )

    const response = await handle(request(path))
    const signal = signals[0]!

    expect(signal.aborted).toBe(bodiless)

    await response.text()
    expect(signal.aborted).toBe(true)
  },
)

test('route and component loaders share the page’s copy of the request that middleware receives', async () => {
  const requests: Request[] = []
  const recordRequest = ({ request }: { request: Request }) => {
    requests.push(request)
    return {}
  }

  const modules = { home: { loader: recordRequest, default: () => null } }
  const handle = createRequestHandler({
    routes: defineRoutes([index('home')]),
    modules,
    createStore: createDefaultStore,
    render: async (document, lifetime, request) => {
      // Start a managed component's loader the way the RSC renderer does when rendering reaches it.
      const { store, context, rawInputs, selectionSignal } = document
      const loadComponent = componentLoaders({ request, store, context }, rawInputs, selectionSignal)
      loadComponent('Badge', { loader: recordRequest }, serializeComponentInputs({})).current()
      lifetime.finishSelections()

      return new Response('Rendered')
    },
    middleware: [
      ({ request }) => {
        requests.push(request)
      },
    ],
  })

  const incoming = request('/', { headers: { Cookie: 'session=ada' }, referrer: 'https://example.com/projects' })
  await (await handle(incoming)).text()

  expect(requests).toHaveLength(3)
  const [middlewareRequest, loaderRequest, componentRequest] = requests

  expect(componentRequest).toBe(loaderRequest)
  // The page's copy has the page's signal, so middleware can discard the page and keep its own work running.
  expect(loaderRequest).not.toBe(middlewareRequest)
  expect(loaderRequest!.url).toBe('https://example.com/')
  expect(loaderRequest!.headers.get('Cookie')).toBe('session=ada')
  expect(loaderRequest!.referrer).toBe('https://example.com/projects')
})

test.each([
  ['a single function', () => {}],
  ['an array with a non-function entry', [() => {}, 'audit']],
  ['undefined', undefined],
])('rejects a route module whose middleware export is %s', (_, middleware) => {
  const modules = { page: { middleware, default: () => null } }

  expect(() =>
    createRequestHandler({ routes: defineRoutes([index('page')]), modules, createStore: createDefaultStore, render }),
  ).toThrow('Route module "page" must export middleware as an array of functions.')
})

test('rejects application middleware with an entry that is not a function', () => {
  const modules = { page: { default: () => null } }

  expect(() =>
    createRequestHandler({
      routes: defineRoutes([index('page')]),
      modules,
      createStore: createDefaultStore,
      render,
      middleware: [
        () => {},
        // @ts-expect-error Every entry must be a middleware function.
        'audit',
      ],
    }),
  ).toThrow('The application middleware module must export middleware as an array of functions.')
})

// The members page is protected, and these visitors have no session.
const readSession: RequestMiddleware = () => {}
const authorize: RequestMiddleware = () => new Response(null, { status: 401 })

type MiddlewareOwner = 'application' | 'route'
const owners: MiddlewareOwner[] = ['application', 'route']

function membersHandler(owner: MiddlewareOwner, middleware: RequestMiddleware[], loader: () => object) {
  const modules = { members: { middleware: owner === 'route' ? middleware : [], loader, default: () => null } }
  const applicationMiddleware = owner === 'application' ? middleware : []

  return createRequestHandler({
    routes: defineRoutes([route('members', 'members')]),
    modules,
    createStore: createDefaultStore,
    render,
    middleware: applicationMiddleware,
  })
}

test.each([
  ['application', 'The application middleware module'],
  ['route', 'Route module "members"'],
] as const)(
  'rejects %s middleware with a missing entry instead of skipping the authorization after it',
  (owner, name) => {
    const middleware: RequestMiddleware[] = []
    middleware[1] = authorize

    expect(() => membersHandler(owner, middleware, () => ({}))).toThrow(
      `${name} must export middleware as an array of functions.`,
    )
  },
)

const changes: [string, (middleware: unknown[]) => void][] = [
  [
    'emptied',
    (middleware) => {
      middleware.length = 0
    },
  ],
  [
    'left with a missing entry',
    (middleware) => {
      delete middleware[0]
    },
  ],
  [
    'given an entry that is not a function',
    (middleware) => {
      middleware[0] = 'audit'
    },
  ],
]

describe.each(owners)('%s middleware', (owner) => {
  test.each(changes)('authorization still denies the request after the exported array is %s', async (_, change) => {
    const loader = vi.fn(() => ({}))
    const middleware = [readSession, authorize]
    const handle = membersHandler(owner, middleware, loader)

    // Requests run the array that was checked when the handler was created.
    change(middleware)
    const response = await handle(request('/members'))

    expect(response.status).toBe(401)
    expect(loader).not.toHaveBeenCalled()
  })

  test('authorization still denies the request when the exported array’s iterator skips entries', async () => {
    const loader = vi.fn(() => ({}))
    const middleware = [readSession, authorize]
    Object.defineProperty(middleware, Symbol.iterator, { value: function* () {} })

    const response = await membersHandler(owner, middleware, loader)(request('/members'))

    expect(response.status).toBe(401)
    expect(loader).not.toHaveBeenCalled()
  })
})

test('a missing step in a running chain answers a logged 500 page instead of skipping to the page', async () => {
  const report = captureErrorLog()

  try {
    const authorizeStep = vi.fn(() => new Response(null, { status: 401 }))
    const page = vi.fn(() => new Response('Members'))
    const steps: MiddlewareStep[] = []
    steps[0] = () => {}
    steps[2] = authorizeStep

    const response = await runMiddleware(steps, page, {
      disconnectSignal: new AbortController().signal,
      passSignal: new AbortController().signal,
    })

    expect(response.status).toBe(500)
    expect(report).toHaveBeenCalledOnce()
    expect(authorizeStep).not.toHaveBeenCalled()
    expect(page).not.toHaveBeenCalled()
  } finally {
    report.mockRestore()
  }
})
