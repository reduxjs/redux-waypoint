import type { LoaderArgs, RequestErrorReporter, RequestMiddleware } from '../../src'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { expect, test, vi } from 'vitest'

import { action, createContextKey, defineRoutes, index, layout, response, route } from '../../src'
import { actionHeader, redirectHeader } from '../../src/actions/protocol'
import { componentHeader } from '../../src/modules/component-protocol'
import { bindApiRoutes } from '../../src/server/api-routes'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore, defineStore } from '../../src/store'
import { deferred } from '../helpers/async'

const request = (path = '/', init?: RequestInit) => new Request(new URL(path, 'https://example.org'), init)

function endpoint(loader: () => unknown, middleware: RequestMiddleware[] = [], reportError?: RequestErrorReporter) {
  return createRequestHandler({
    routes: defineRoutes([index('feed')]),
    api: { modules: { feed: { loader } }, ancestors: {} },
    loadPages: async () => {
      throw new Error('An API request loaded a page.')
    },
    createStore: createDefaultStore,
    middleware,
    reportError,
  })
}

test('checks loader and middleware exports after resolving module bindings', () => {
  const bind = (module: { loader: unknown; middleware?: unknown }) =>
    bindApiRoutes({ modules: { 'feed.api.ts': module }, ancestors: {} })

  expect(() => bind({ loader: 'invalid' })).toThrow(/feed\.api\.ts.*loader function/)
  expect(() => bind({ loader: () => [], middleware: undefined })).toThrow(/feed\.api\.ts.*middleware/)
})

test('runs middleware once per matched file and creates the store only after authorization', async () => {
  const user = createContextKey<string>('user')
  const events: string[] = []
  const app: RequestMiddleware = async ({ request, context }, next) => {
    events.push('application')
    context.set(user, request.headers.get('X-User') ?? 'guest')
    const result = await next()
    result.headers.append('X-Order', 'application')
  }

  const authorize: RequestMiddleware<unknown> = async ({ context, params }, next) => {
    events.push('layout')
    if (context.get(user) !== params.name) return new Response('Forbidden', { status: 403 })
    const result = await next()
    result.headers.append('X-Order', 'layout')
  }

  const feed: RequestMiddleware = async (_args, next) => {
    events.push('feed')
    const result = await next()
    result.headers.append('X-Order', 'feed')
  }

  const createStore = vi.fn(createDefaultStore)
  const loader = vi.fn(({ context, params, request, search, store }: LoaderArgs) => {
    events.push('loader')
    return { user: context.get(user), params, search, method: request.method, route: store.getState().waypoint }
  })
  const middleware = [authorize]
  const loadPages = vi.fn(async () => ({
    modules: { account: { default: () => null, middleware } },
    render: async () => new Response('Page'),
  }))

  const handle = createRequestHandler({
    routes: defineRoutes([layout('account', [route('users/:name', 'account', [route('feed', 'feed')])])]),
    api: {
      ancestors: { account: { middleware } },
      modules: { feed: { middleware: [feed], loader } },
    },
    createStore,
    middleware: [app],
    loadPages,
  })

  const denied = await handle(request('/users/ada/feed'))
  expect(denied.status).toBe(403)
  expect(await denied.text()).toBe('Forbidden')
  expect(events).toEqual(['application', 'layout'])
  expect(createStore).not.toHaveBeenCalled()
  expect(loader).not.toHaveBeenCalled()

  events.length = 0
  const allowed = await handle(request('/users/ada/feed?tag=one&tag=two', { headers: { 'X-User': 'ada' } }))
  expect(await allowed.json()).toEqual({
    user: 'ada',
    params: { name: 'ada' },
    search: { tag: ['one', 'two'] },
    method: 'GET',
    route: { pathname: '/users/ada/feed', pattern: '/users/:name/feed' },
  })
  expect(loader.mock.calls[0]?.[0].context).not.toHaveProperty('set')
  expect(createStore.mock.calls[0]?.[2]).toBe(loader.mock.calls[0]?.[0].context)
  expect(allowed.headers.get('X-Order')).toBe('feed, layout, application')
  expect(events).toEqual(['application', 'layout', 'feed', 'loader'])
  expect(loadPages).not.toHaveBeenCalled()

  // The page uses the same validated middleware as the API even if the exported array has since changed.
  middleware.length = 0
  const page = await handle(request('/users/ada'))
  expect(page.status).toBe(403)
  expect(await page.text()).toBe('Forbidden')
})

test('an API URL rejects unsupported methods before processing actions even when pages accept POST', async () => {
  const loader = vi.fn()
  const pageResponse = vi.fn((_request: Request, response: Response) => response)
  const loadPages = vi.fn(async () => ({
    modules: { page: { default: () => null, actions: { edit: action({ handler: () => ({}) }) } } },
    render: async () => new Response('Page'),
  }))
  const handle = createRequestHandler({
    routes: defineRoutes([index('page'), route('feed', 'feed')]),
    api: { modules: { feed: { loader } }, ancestors: {} },
    middleware: [
      ({ request }) => {
        if (request.method === 'OPTIONS') return new Response(null, { status: 204 })
      },
    ],
    loadPages,
    createStore: createDefaultStore,
    pageResponse,
  })

  const pages = await Promise.all([handle(request()), handle(request())])
  for (const page of pages) expect(await page.text()).toBe('Page')
  expect(loadPages).toHaveBeenCalledOnce()
  expect(pageResponse).toHaveBeenCalledTimes(2)

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const incoming = request('/feed', {
      method,
      headers: { [actionHeader]: 'invalid', 'Content-Type': 'application/json' },
      body: '{',
    })
    const result = await handle(incoming)
    expect(result.status).toBe(405)
    expect(result.headers.get('Allow')).toBe('GET, HEAD')
    expect(incoming.bodyUsed).toBe(false)
  }

  const preflight = await handle(request('/feed', { method: 'OPTIONS' }))
  expect(preflight.status).toBe(204)
  expect(loader).not.toHaveBeenCalled()
  expect(pageResponse).toHaveBeenCalledTimes(2)
})

test('serializes complete loader results directly as JSON', async () => {
  for (const value of [null, true, 0, 'ready', ['Ada', 'Grace'], { count: 2 }]) {
    const result = await endpoint(() => value)(request())
    expect(result.headers.get('Content-Type')).toBe('application/json')
    expect(await result.json()).toEqual(value)
  }
})

test('returns response() data with the chosen HTTP options and omits the body for HEAD', async () => {
  const handle = endpoint(async () =>
    response(
      { message: 'Missing' },
      {
        status: 'not_found',
        statusText: 'Unknown Project',
        headers: [
          ['Set-Cookie', 'a=1'],
          ['Set-Cookie', 'b=2'],
          ['Cache-Control', 'max-age=42'],
        ],
      },
    ),
  )

  for (const method of ['GET', 'HEAD']) {
    const result = await handle(request('/', { method }))
    expect(result.status).toBe(404)
    expect(result.statusText).toBe('Unknown Project')
    expect(result.headers.get('Content-Type')).toBe('application/json')
    expect(result.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(result.headers.get('Cache-Control')).toBe('max-age=42')
    if (method === 'GET') expect(await result.json()).toEqual({ message: 'Missing' })
    else expect(result.body).toBeNull()
  }
})

test('a component header cannot change redirects or cache policy on an API route', async () => {
  const redirect = () => Response.redirect('https://example.org/sign-in', 307)
  const headers = { [componentHeader]: 'widget' }

  for (const handle of [
    endpoint(() => {
      throw redirect()
    }),
    endpoint(() => null, [redirect]),
  ]) {
    const result = await handle(request('/', { headers }))
    expect(result.status).toBe(307)
    expect(result.body).toBeNull()
    expect(result.headers.get('Location')).toBe('https://example.org/sign-in')
    expect(result.headers.has(redirectHeader)).toBe(false)
    expect(result.headers.has('Cache-Control')).toBe(false)
  }
})

test('a malformed search on a matched API route is a non-HTML 400', async () => {
  const loader = vi.fn()
  const result = await endpoint(loader)(request('/?key=%ZZ'))
  expect(result.status).toBe(400)
  expect(result.headers.get('Content-Type')).toBeNull()
  expect(loader).not.toHaveBeenCalled()
})

test('reports unexpected API failures without exposing details or caching the response', async () => {
  const failure = new Error('Private details')
  const fail = () => {
    throw failure
  }
  const cache: RequestMiddleware = async (_args, next) => {
    const result = await next()
    result.headers.set('Cache-Control', 'public')
  }

  for (const { loader, middleware, error, phase } of [
    { loader: fail, middleware: [cache], error: failure, phase: 'loader' },
    { loader: () => 1n, middleware: [cache], error: expect.any(TypeError), phase: 'loader' },
    { loader: () => null, middleware: [cache, fail], error: failure, phase: 'middleware' },
  ]) {
    const reportError = vi.fn()
    const incoming = request()
    const result = await endpoint(loader, middleware, reportError)(incoming)

    expect(reportError).toHaveBeenCalledExactlyOnceWith(error, {
      request: incoming,
      phase,
      ...(phase === 'loader' && { file: 'feed' }),
    })
    expect(result.status).toBe(500)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(await result.text()).not.toMatch(/html|Private details/i)
  }
})

test.each(['complete', 'cancel', 'replace', 'head'])(
  'keeps the loader signal and RTK Query alive for a native stream until %s',
  async (ending) => {
    const upstream = deferred<AbortSignal>()
    const api = createApi({
      baseQuery: fakeBaseQuery(),
      endpoints: (build) => ({
        pending: build.query<string, void>({
          queryFn(_arg, { signal }) {
            upstream.resolve(signal)
            return new Promise(() => {})
          },
        }),
      }),
    })
    const createStore = defineStore({ apis: [api] })
    const loaderSignal = deferred<AbortSignal>()
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()

    function loader({ store, request }: LoaderArgs<ReturnType<typeof createStore>>) {
      loaderSignal.resolve(request.signal)
      void store.dispatch(api.endpoints.pending.initiate())
      return new Response(readable, { headers: { 'Content-Type': 'application/octet-stream' } })
    }

    const handle = createRequestHandler({
      routes: defineRoutes([index('download')]),
      api: { modules: { download: { loader } }, ancestors: {} },
      loadPages: async () => {
        throw new Error('Unexpected page request')
      },
      createStore,
      middleware: [
        async (_args, next) => {
          await next()
          if (ending === 'replace') return new Response('Replaced')
        },
      ],
    })

    const result = await handle(request('/', { method: ending === 'head' ? 'HEAD' : 'GET' }))
    const signal = await loaderSignal.promise
    const query = await upstream.promise

    if (ending === 'head') {
      expect(result.body).toBeNull()
      expect(result.headers.get('Content-Type')).toBe('application/octet-stream')
    } else {
      expect(signal.aborted).toBe(false)
      expect(query.aborted).toBe(false)

      if (ending === 'complete') {
        const bytes = result.bytes()
        await writer.write(Uint8Array.of(0, 255))
        await writer.close()
        expect(await bytes).toEqual(Uint8Array.of(0, 255))
      } else if (ending === 'replace') {
        expect(await result.text()).toBe('Replaced')
      } else {
        await result.body?.cancel()
      }
    }

    expect(signal.aborted).toBe(true)
    expect(query.aborted).toBe(true)
    writer.releaseLock()
  },
)

test('cancels a native response that arrives after a client disconnects', async () => {
  const pending = deferred<Response>()
  const canceled = vi.fn()
  const client = new AbortController()
  const handle = endpoint(() => pending.promise)
  const result = handle(request('/', { signal: client.signal }))
  client.abort()
  await expect(result).rejects.toBe(client.signal.reason)

  pending.resolve(new Response(new ReadableStream({ cancel: canceled })))
  await vi.waitFor(() => expect(canceled).toHaveBeenCalledWith(client.signal.reason))
})
