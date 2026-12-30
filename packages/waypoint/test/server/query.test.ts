import type { BaseQueryApi, FetchArgs } from '@reduxjs/toolkit/query'

import type { LoaderArgs, RequestMiddleware } from '../../src'

import { createApi } from '@reduxjs/toolkit/query'
import { apiRouteQuery } from '@reduxjs/waypoint/query'
import { expect, test, vi } from 'vitest'

import { createContextKey, defineRoutes, defineStore, response, route } from '../../src'
import { createRequestHandler } from '../../src/server/request'
import { deferred } from '../helpers/async'

const reports = createApi({
  baseQuery: apiRouteQuery({
    baseUrl: '/reports',
    prepareHeaders(headers) {
      headers.set('X-Client', 'reports')
    },
  }),
  endpoints: (build) => ({
    read: build.query<unknown, string | FetchArgs>({ query: (arg) => arg }),
  }),
})

const createStore = defineStore({ apis: [reports] })
type ReportLoader = LoaderArgs<ReturnType<typeof createStore>>

async function read(store: ReportLoader['store'], arg: string | FetchArgs) {
  const { data, error } = await store.dispatch(reports.endpoints.read.initiate(arg))
  return { data, error }
}

const origin = 'https://example.org'
const start = (init?: RequestInit) => new Request(origin + '/start', init)

/** An API route can itself use RTK Query. Neither request should even import the page graph. */
function app(
  run: (args: ReportLoader) => unknown,
  report: (args: ReportLoader) => unknown,
  middleware: RequestMiddleware[] = [],
  ancestor: RequestMiddleware<unknown>[] = [],
  leaf: RequestMiddleware<unknown>[] = [],
) {
  return createRequestHandler({
    routes: defineRoutes([route('start', 'start'), route('reports', 'page', [route(':id', 'report')])]),
    api: {
      modules: { start: { loader: run }, report: { loader: report, middleware: leaf } },
      ancestors: { page: { middleware: ancestor } },
    },
    middleware,
    createStore,
    loadPages: async () => {
      throw new Error('A local query tried to load pages.')
    },
  })
}

test('runs application, ancestor and leaf middleware before the local loader, including access checks', async () => {
  const user = createContextKey<string | null>('user')
  const calls: string[] = []
  const identify: RequestMiddleware = ({ request, context }) => {
    const path = new URL(request.url).pathname
    calls.push(path)
    context.set(user, request.headers.get('Authorization'))
    if (path !== '/start' && !context.get(user)) return Response.json('Sign in', { status: 401 })
  }
  const authorize: RequestMiddleware<unknown> = ({ context, params }) => {
    calls.push('ancestor')
    if (context.get(user) !== params.id) return Response.json('Forbidden', { status: 403 })
  }
  const checkSession: RequestMiddleware = ({ request }) => {
    calls.push('leaf')
    if (!request.headers.has('Cookie')) return Response.json('Expired', { status: 403 })
  }

  const handle = app(
    ({ store }) => read(store, { url: '/ada?sort=asc', params: { filter: 'a & b', skip: undefined } }),
    ({ request, store, search, context }) => {
      calls.push('loader')
      return response(
        {
          user: context.get(user),
          headers: Object.fromEntries(request.headers),
          route: store.getState().waypoint,
          search,
        },
        { headers: { 'Set-Cookie': 'session=renewed' } },
      )
    },
    [identify],
    [authorize],
    [checkSession],
  )

  const query = async (headers: Record<string, string>) => {
    calls.length = 0
    const outer = await handle(start({ headers }))
    expect(outer.headers.has('Set-Cookie')).toBe(false)
    return outer.json()
  }

  expect(await query({})).toEqual({ error: { status: 401, data: 'Sign in' } })
  expect(calls).toEqual(['/start', '/reports/ada'])
  expect(await query({ Authorization: 'grace' })).toEqual({ error: { status: 403, data: 'Forbidden' } })
  expect(calls).toEqual(['/start', '/reports/ada', 'ancestor'])
  expect(await query({ Authorization: 'ada' })).toEqual({ error: { status: 403, data: 'Expired' } })
  expect(calls).toEqual(['/start', '/reports/ada', 'ancestor', 'leaf'])

  expect(
    await query({ Authorization: 'ada', Cookie: 'session=123', 'X-Private': 'secret', Accept: 'text/html' }),
  ).toEqual({
    data: {
      user: 'ada',
      headers: { authorization: 'ada', cookie: 'session=123', accept: 'application/json', 'x-client': 'reports' },
      route: { pathname: '/reports/ada', pattern: '/reports/:id' },
      search: { sort: 'asc', filter: 'a & b' },
    },
  })
  expect(calls).toEqual(['/start', '/reports/ada', 'ancestor', 'leaf', 'loader'])
})

test('concurrent requests and sibling queries have distinct credentials, contexts and stores', async () => {
  const stores = new Set()
  const contexts = new Set()
  function record({ store, context }: ReportLoader) {
    stores.add(store)
    contexts.add(context)
  }

  const handle = app(
    (args) => {
      record(args)
      return Promise.all([
        read(args.store, 'mine'),
        read(args.store, { url: 'guest', credentials: 'omit' }),
        read(args.store, { url: 'other', headers: { Authorization: 'override', Cookie: 'own' } }),
      ])
    },
    (args) => {
      record(args)
      const { headers, url } = args.request
      return [new URL(url).origin, headers.get('Authorization'), headers.get('Cookie')]
    },
  )

  await Promise.all(
    ['ada', 'grace'].map(async (user) => {
      const host = 'https://' + user + '.example.org'
      const result = await handle(new Request(host + '/start', { headers: { Authorization: user, Cookie: user } }))
      expect(await result.json()).toEqual([
        { data: [host, user, user] },
        { data: [host, null, null] },
        { data: [host, 'override', 'own'] },
      ])
    }),
  )
  expect(stores.size).toBe(8)
  expect(contexts.size).toBe(8)
})

function queryApi({ context, store }: ReportLoader): BaseQueryApi {
  const controller = new AbortController()
  return {
    extra: context,
    endpoint: 'read',
    type: 'query',
    dispatch: store.dispatch,
    getState: store.getState,
    signal: controller.signal,
    abort: () => controller.abort(),
  }
}

test.each([
  { arg: 'reports/ada', options: {} },
  { arg: { url: '/reports/ada', params: { page: 2 } }, options: {} },
  { arg: '//example.org/reports/ada', options: { baseUrl: '/other' } },
])('prepareHeaders sees the original endpoint argument $arg', async ({ arg, options }) => {
  const path = typeof arg === 'string' ? arg : arg.url
  let preparedArg: string | FetchArgs | undefined
  const query = apiRouteQuery({
    ...options,
    prepareHeaders(headers, api) {
      preparedArg = api.arg
      headers.set('X-Path', typeof api.arg === 'string' ? api.arg : api.arg.url)
    },
  })
  const handle = app(
    async (args) => (await query(arg, queryApi(args), {})).data,
    ({ request }) => request.headers.get('X-Path'),
  )

  const result = await handle(start())
  expect(await result.json()).toBe(path)
  expect(preparedArg).toBe(arg)
})

test('resolves paths without a prefix and preserves custom response handling and RTK metadata', async () => {
  const query = apiRouteQuery()
  const handle = app(
    async (args) => {
      const result = await query(
        {
          url: 'reports/ada',
          params: { page: 2 },
          responseHandler: async (response) => (await response.text()).toUpperCase(),
          validateStatus: (response) => response.status === 409,
        },
        queryApi(args),
        {},
      )
      return {
        data: result.data,
        url: result.meta?.request.url,
        cookie: result.meta?.request.headers.get('Cookie'),
        status: result.meta?.response?.status,
      }
    },
    () => new Response('conflict', { status: 409 }),
  )

  const result = await handle(start({ headers: { Cookie: 'private' } }))
  expect(await result.json()).toEqual({
    data: 'CONFLICT',
    url: origin + '/reports/ada?page=2',
    cookie: null,
    status: 409,
  })
})

test('preserves fetchBaseQuery status, parsing and method handling', async () => {
  const handle = app(
    ({ store }) =>
      Promise.all([
        read(store, 'missing'),
        read(store, 'text'),
        read(store, { url: 'text', responseHandler: 'content-type' }),
        read(store, { url: 'text', method: 'HEAD' }),
        read(store, { url: 'text', method: 'POST', body: { title: 'new' } }),
      ]),
    ({ params }) => (params.id === 'missing' ? response({ missing: true }, { status: 404 }) : new Response('hello')),
  )

  const result = await handle(start())
  expect(await result.json()).toEqual([
    { error: { status: 404, data: { missing: true } } },
    { error: { status: 'PARSING_ERROR', originalStatus: 200, data: 'hello', error: expect.any(String) } },
    { data: 'hello' },
    { data: null },
    { error: { status: 405, data: null } },
  ])
})

test('never fetches a miss, a page, another origin, a redirect target or an active API route', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected HTTP'))
  const loader = vi.fn(({ params, store }: ReportLoader) => {
    if (params.id === 'nested') return read(store, origin + '/start?again')
    if (params.id === 'recursive') return read(store, 'recursive?again')
    return Response.redirect('https://other.example/secret', 307)
  })
  const handle = app(
    ({ store }) =>
      Promise.all([
        read(store, origin + '/missing'),
        read(store, origin + '/reports'),
        read(store, 'https://other.example/reports/ada'),
        read(store, '//other.example/reports/ada'),
        read(store, 'blob:https://example.org/reports/ada'),
        read(store, 'https://user:secret@example.org/reports/ada'),
        read(store, 'redirect'),
        read(store, 'nested'),
        read(store, 'recursive'),
      ]),
    loader,
  )

  try {
    const result = await handle(start({ headers: { Cookie: 'session=secret' } }))
    const failed = { error: { status: 'FETCH_ERROR', error: expect.any(String) } }
    expect(await result.json()).toEqual([
      { error: { status: 404, data: null } },
      { error: { status: 404, data: null } },
      failed,
      failed,
      failed,
      failed,
      { error: { status: 307, data: null } },
      { data: failed },
      { data: failed },
    ])
    expect(loader).toHaveBeenCalledTimes(3)
    expect(network).not.toHaveBeenCalled()
  } finally {
    network.mockRestore()
  }
})

test('server stores without the default request context fail closed even for absolute URLs', async () => {
  const custom = defineStore({
    apis: [reports],
    middleware: (defaults, context) => defaults({ thunk: { extraArgument: { context } } }),
  })
  const handle = app(
    async ({ context }) => {
      const route = { pathname: '/', pattern: '/' }
      const errors = []
      for (const store of [createStore(route), custom(route, undefined, context)]) {
        const result = await store.dispatch(reports.endpoints.read.initiate(origin + '/reports/ada'))
        errors.push(result.error)
        store.dispatch(reports.util.resetApiState())
      }
      return errors
    },
    () => 'unreachable',
  )

  const failure = { status: 'FETCH_ERROR', error: expect.stringContaining('request context') }
  const result = await handle(start())
  expect(await result.json()).toEqual([failure, failure])
})

test.each(['caller', 'query'])('aborting the %s stops a pending local loader', async (source) => {
  const caller = new AbortController()
  const started = deferred<AbortSignal>()
  const handle = app(
    async ({ store }) => {
      const query = store.dispatch(reports.endpoints.read.initiate('slow'))
      await started.promise
      if (source === 'query') query.abort()
      return (await query).error
    },
    ({ request }) => {
      started.resolve(request.signal)
      return new Promise(() => {})
    },
  )

  const result = handle(start({ signal: caller.signal }))
  const signal = await started.promise
  if (source === 'caller') {
    caller.abort()
    await expect(result).rejects.toBe(caller.signal.reason)
  } else {
    const response = await result
    expect(signal.aborted).toBe(true)
    expect(await response.json()).toMatchObject({ name: 'AbortError' })
    expect(caller.signal.aborted).toBe(false)
  }
  expect(signal.aborted).toBe(true)
})

test('rejects event streams and times out unfinished response bodies, canceling both producers', async () => {
  const canceled = vi.fn()
  const handle = app(
    ({ store }) => Promise.all([read(store, 'events'), read(store, { url: 'slow', timeout: 50 })]),
    ({ params }) =>
      new Response(new ReadableStream({ cancel: canceled }), {
        headers: { 'Content-Type': params.id === 'events' ? 'text/event-stream; charset=utf-8' : 'application/json' },
      }),
  )

  const result = await handle(start())
  expect(await result.json()).toMatchObject([
    { error: { status: 'FETCH_ERROR' } },
    { error: { status: 'TIMEOUT_ERROR' } },
  ])
  expect(canceled).toHaveBeenCalledTimes(2)
})
