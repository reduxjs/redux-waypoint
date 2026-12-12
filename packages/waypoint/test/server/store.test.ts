import type { Middleware } from '@reduxjs/toolkit'

import type { LoaderArgs, RequestContext } from '../../src/index'

import { createApi, fakeBaseQuery, fetchBaseQuery } from '@reduxjs/toolkit/query'
import { createElement } from 'react'
import { useDispatch, useSelector, useStore } from 'react-redux'
import { expect, test, vi } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { createContextKey, defineRoutes, index, layout, requestContext, route } from '../../src/index'
import { finishDelivery, updateDelivery, startDelivery } from '../../src/internal/hydration'
import { queryApisOf } from '../../src/internal/query-cache'
import { createRequestContext } from '../../src/request-context'
import { defineStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { readVisits, visits } from '../fixtures/visits'
import { deferred } from '../helpers/async'

const createAppStore = defineStore({
  reducer: { visits: visits.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
})
type AppStore = ReturnType<typeof createAppStore>
const useAppSelector = useSelector.withTypes<ReturnType<AppStore['getState']>>()

test('the default document store contains the matched pattern and original pathname before loaders run', async () => {
  const handle = createDocumentHandler(defineRoutes([route('files/*', 'files')]), {
    files: {
      loader({ store }) {
        expect(store.getState().waypoint).toEqual({ pattern: '/files/*', pathname: '/files/a%2Fb' })

        return {}
      },

      default() {
        const pathname = useSelector((state: { waypoint: { pathname: string } }) => state.waypoint.pathname)

        return createElement('p', null, pathname)
      },
    },
  })

  const response = await handle(new Request('https://example.com/files/a%2Fb?view=details'))

  expect(await response.text()).toContain('<p>/files/a%2Fb</p>')
})

test('matched loaders and React Redux hooks use the same configured store', async () => {
  const factory = vi.fn(createAppStore)
  const seen = vi.fn()

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('home')])]),
    {
      shell: {
        loader({ store }) {
          seen(store)
          store.dispatch(visits.actions.increment())

          return {}
        },

        default({ children }) {
          seen(useStore())

          return createElement('main', null, children)
        },
      },

      home: {
        loader({ store }) {
          seen(store)
          const previous = store.dispatch('readVisits')
          store.dispatch((dispatch) => dispatch(visits.actions.increment()))

          expect(store.dispatch('readVisits')).toBe(previous + 1)

          return {}
        },

        default() {
          const store = useStore()
          seen(store)
          expect(useDispatch()).toBe(store.dispatch)

          const count = useAppSelector((state) => state.visits)

          return createElement('p', null, count)
        },
      },
    },
    factory,
  )

  const response = await handle(new Request('https://example.com/'))

  expect(factory).toHaveBeenCalledTimes(1)

  const store = factory.mock.results[0]?.value
  expect(seen.mock.calls).toHaveLength(4)
  for (const [observed] of seen.mock.calls) expect(observed).toBe(store)

  expect(await response.text()).toContain('<main><p>2</p></main>')
})

test('overlapping documents retain independent state even when their loaders resume out of order', async () => {
  const firstLoader = deferred<void>()
  const factory = vi.fn(createAppStore)
  const handle = createDocumentHandler(
    defineRoutes([route(':name', 'page')]),
    {
      page: {
        async loader({ params, store }) {
          store.dispatch(visits.actions.increment())
          if (params.name === 'first') await firstLoader.promise

          return {}
        },

        default() {
          const value = useAppSelector((state) => state.waypoint.pathname + ':' + state.visits)

          return createElement('p', null, value)
        },
      },
    },
    factory,
  )

  const first = handle(new Request('https://example.com/first'))

  try {
    const second = await handle(new Request('https://example.com/second'))

    expect(await second.text()).toContain('<p>/second:1</p>')
  } finally {
    firstLoader.resolve()
  }

  expect(await (await first).text()).toContain('<p>/first:1</p>')
  expect(factory).toHaveBeenCalledTimes(2)
  expect(factory.mock.results[0]?.value).not.toBe(factory.mock.results[1]?.value)
})

test('a failed loader leaves the next request with fresh application state', async () => {
  const failure = new Error('Failed after dispatch')
  expectConsoleError('Module "page" failed.', failure)

  const handle = createDocumentHandler(
    defineRoutes([route(':name', 'page')]),
    {
      page: {
        loader({ params, store }) {
          if (params.name === 'fail') {
            store.dispatch(visits.actions.increment())
            throw failure
          }

          return {}
        },

        default() {
          const count = useAppSelector((state) => state.visits)

          return createElement('p', null, count)
        },
      },
    },
    createAppStore,
  )

  const failed = await handle(new Request('https://example.com/fail'))
  expect(failed.status).toBe(500)

  const next = await handle(new Request('https://example.com/next'))
  expect(await next.text()).toContain('<p>0</p>')
})

test('creates no store for unmatched paths or unsupported methods', async () => {
  const factory = vi.fn(createAppStore)
  const handle = createDocumentHandler(defineRoutes([index('home')]), { home: { default: () => null } }, factory)

  for (const [method, pathname, status] of [
    ['HEAD', '/missing', 404],
    ['GET', '/missing', 404],
    ['POST', '/', 405],
  ] as const) {
    const response = await handle(new Request(new URL(pathname, 'https://example.com'), { method }))
    expect(response.status).toBe(status)
  }

  expect(factory).not.toHaveBeenCalled()
})

test('creates one store for a matched HEAD request, for its loaders to use', async () => {
  const factory = vi.fn(createAppStore)
  const loaderStores: unknown[] = []

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        loader({ store }) {
          loaderStores.push(store)
          return {}
        },
        default: () => null,
      },
    },
    factory,
  )

  const response = await handle(new Request('https://example.com/', { method: 'HEAD' }))

  expect(response.status).toBe(200)
  expect(factory).toHaveBeenCalledOnce()
  expect(loaderStores).toHaveLength(1)
  expect(loaderStores[0]).toBe(factory.mock.results[0]?.value)
})

test('rejects application reducers that claim the waypoint state key', () => {
  const reducer = { waypoint: visits.reducer }
  // @ts-expect-error Untyped configuration can supply the reserved reducer key.
  expect(() => defineStore({ reducer })({ pathname: '/', pattern: '/' })).toThrow(/waypoint/i)
})

test('document restoration seeds application reducers and middleware in a fresh store', () => {
  const route = { pathname: '/projects/42', pattern: '/projects/:id' }
  const server = createAppStore(route)
  server.dispatch(visits.actions.increment())

  const snapshot = server.getState()
  const browser = createAppStore(route, snapshot)

  expect(browser).not.toBe(server)
  expect(browser.getState()).toEqual(snapshot)
  expect(browser.dispatch('readVisits')).toBe(1)

  browser.dispatch(visits.actions.increment())

  expect(browser.getState().visits).toBe(2)
  expect(server.getState()).toEqual(snapshot)
})

test('a restored store resumes its delivery and preserves previous local edits', () => {
  const createStore = defineStore({ reducer: { visits: visits.reducer, serverCount: (state = 0) => state } })
  const route = { pathname: '/projects/42', pattern: '/projects/:id' }
  const store = createStore(route)
  const delivery = startDelivery(route, { slices: {} })
  store.dispatch(delivery)
  store.dispatch(visits.actions.increment())

  const restored = createStore(route, structuredClone(store.getState()))
  restored.dispatch(updateDelivery(delivery.meta, { slices: { visits: 10, serverCount: 2 } }))
  restored.dispatch(finishDelivery(delivery.meta))

  expect(restored.getState()).toEqual({
    waypoint: { ...route, localEdits: ['visits'], serverSlices: ['serverCount'] },
    visits: 1,
    serverCount: 2,
  })
})

function createProjectsApi<Path extends string>(reducerPath: Path) {
  return createApi({
    reducerPath,
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      getOpenTasks: build.query<number, string>({ queryFn: () => ({ data: 3 }) }),
    }),
  })
}

const projectsApi = createProjectsApi('projectsApi')

test('apis alone installs each API in a fresh request store', async () => {
  const archivedApi = createProjectsApi('archivedApi')
  const createStore = defineStore({ apis: [projectsApi, archivedApi] })
  const route = { pathname: '/projects/alpha', pattern: '/projects/:id' }
  const store = createStore(route)

  await store.dispatch(projectsApi.endpoints.getOpenTasks.initiate('alpha')).unwrap()
  await store.dispatch(archivedApi.endpoints.getOpenTasks.initiate('beta')).unwrap()

  const state = store.getState()
  expect(projectsApi.endpoints.getOpenTasks.select('alpha')(state).data).toBe(3)
  expect(archivedApi.endpoints.getOpenTasks.select('beta')(state).data).toBe(3)
  expect(archivedApi.endpoints.getOpenTasks.select('alpha')(state).isUninitialized).toBe(true)
  expect(queryApisOf(store)).toEqual([projectsApi, archivedApi])

  const next = createStore(route)
  expect(projectsApi.endpoints.getOpenTasks.select('alpha')(next.getState()).isUninitialized).toBe(true)
  expect(queryApisOf(next)).toEqual([projectsApi, archivedApi])

  store.dispatch(projectsApi.util.resetApiState())
  store.dispatch(archivedApi.util.resetApiState())
})

test('explicit API middleware keeps its position and missing API middleware is appended once', () => {
  const explicit = createProjectsApi('explicit')
  const automatic = createProjectsApi('automatic')
  const installedExplicit = vi.spyOn(explicit, 'middleware')
  const installedAutomatic = vi.spyOn(automatic, 'middleware')
  const applicationMiddleware = vi.fn<Middleware>(() => (next) => (action) => next(action))

  const createStore = defineStore({
    reducer: { explicit: explicit.reducer },
    middleware: (defaults) => defaults().concat(explicit.middleware, applicationMiddleware),
    apis: [automatic, explicit],
  })
  createStore({ pathname: '/', pattern: '/' })

  expect(installedExplicit).toHaveBeenCalledOnce()
  expect(installedAutomatic).toHaveBeenCalledOnce()
  expect(installedExplicit).toHaveBeenCalledBefore(applicationMiddleware)
  expect(applicationMiddleware).toHaveBeenCalledBefore(installedAutomatic)
})

test('rejects an explicit reducer that belongs to another API at the declared path', () => {
  const other = createProjectsApi('projectsApi')
  expect(() => defineStore({ reducer: { projectsApi: other.reducer }, apis: [projectsApi] })).toThrow(
    /projectsApi.*reducer/i,
  )
})

test('rejects an explicit alias that would install the same cache twice', () => {
  expect(() => defineStore({ reducer: { archived: projectsApi.reducer }, apis: [projectsApi] })).toThrow(
    /archived.*projectsApi|projectsApi.*archived/,
  )
})

test('rejects duplicate APIs and distinct APIs competing for the same reducer path', () => {
  const other = createProjectsApi('projectsApi')
  expect(() => defineStore({ apis: [projectsApi, projectsApi] })).toThrow(/multiple.*projectsApi/i)
  expect(() => defineStore({ apis: [projectsApi, other] })).toThrow(/multiple.*projectsApi/i)
})

test('rejects registrations that claim different paths for the same API reducer', () => {
  const alias = { ...projectsApi, reducerPath: 'archiveApi' }
  expect(() => defineStore({ apis: [projectsApi, alias] })).toThrow(/projectsApi.*archiveApi.*same reducer/i)
})

test('rejects an API whose reducer would replace Waypoint route state', () => {
  const reserved = createProjectsApi('waypoint')
  expect(() => defineStore({ apis: [reserved] })).toThrow(/waypoint.*reserved/i)
})

test('the first store rejects an RTK Query API that apis does not declare', () => {
  const createStore = defineStore({
    reducer: { [projectsApi.reducerPath]: projectsApi.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(projectsApi.middleware),
  })

  expect(() => createStore({ pathname: '/', pattern: '/' })).toThrow(
    `Reducer "projectsApi" is an RTK Query API. Add it to defineStore's apis option so Waypoint can deliver its cache entries.`,
  )
})

test('stores without RTK Query APIs declare none, even with a slice that has queries and config fields', () => {
  const searches = (state = { queries: { recent: 'waypoint' }, config: { pageSize: 10 } }) => state
  const store = defineStore({ reducer: { searches, visits: visits.reducer } })({ pathname: '/', pattern: '/' })

  expect(store.getState().searches.queries.recent).toBe('waypoint')
  expect(queryApisOf(store)).toEqual([])
})

const serviceToken = createContextKey<string | null>('serviceToken')

test('the request store factory receives a read-only context with the values that route middleware set', async () => {
  const factory = vi.fn(createAppStore)
  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        middleware: [({ context }) => context.set(serviceToken, 'demo-token')],
        default: () => null,
      },
    },
    factory,
  )

  await (await handle(new Request('https://example.com/'))).text()

  const context = factory.mock.calls[0]?.[2]
  expect(context?.get(serviceToken)).toBe('demo-token')
  expect(context).not.toHaveProperty('set')
})

test('default thunks receive the read-only request context outside Redux state', () => {
  const request = createRequestContext()
  request.middleware.set(serviceToken, 'demo-token')
  request.seal()

  const route = { pathname: '/', pattern: '/' }
  const store = defineStore()(route, undefined, request.loaders)
  const extra = store.dispatch((_dispatch, _getState, extra) => extra)

  expect(extra).toBe(request.loaders)
  expect(extra).not.toHaveProperty('set')
  expect(store.getState()).toStrictEqual({ waypoint: route })
})

test('customizing the default middleware preserves the request reader and the application middleware', () => {
  const { loaders } = createRequestContext()
  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (defaults) => defaults({ serializableCheck: false }).concat(readVisits),
  })
  const store = createStore({ pathname: '/', pattern: '/' }, undefined, loaders)

  expect(store.dispatch((_dispatch, _getState, extra) => extra)).toBe(loaders)
  expect(store.dispatch('readVisits')).toBe(0)
})

test.each([undefined, null, false, { custom: 'value' }])(
  'an explicit thunk extra %j replaces the context',
  (extraArgument) => {
    const createStore = defineStore({
      middleware: (defaults) => defaults({ thunk: { extraArgument } }),
    })
    const store = createStore({ pathname: '/', pattern: '/' }, undefined, createRequestContext().loaders)

    expect(store.dispatch((_dispatch, _getState, extra) => extra)).toBe(extraArgument)
  },
)

test('disabling thunks still allows application middleware to extend dispatch', () => {
  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (defaults) => defaults({ thunk: false }).concat(readVisits),
  })
  const store = createStore({ pathname: '/', pattern: '/' }, undefined, createRequestContext().loaders)

  expect(store.dispatch('readVisits')).toBe(0)
  // @ts-expect-error Without thunk middleware, Redux rejects functions.
  expect(() => store.dispatch(() => 1)).toThrow(/plain objects/)
})

test('the middleware callback receives the request context on the server and undefined when restoring', () => {
  const contexts: (RequestContext | undefined)[] = []
  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (getDefaultMiddleware, context) => {
      contexts.push(context)
      return getDefaultMiddleware()
    },
  })
  const route = { pathname: '/', pattern: '/' }
  const { loaders: serverContext } = createRequestContext()

  const server = createStore(route, undefined, serverContext)
  const restored = createStore(route, server.getState())

  expect(server.dispatch((_dispatch, _getState, extra) => extra)).toBe(serverContext)
  expect(restored.dispatch((_dispatch, _getState, extra) => extra)).toBeUndefined()
  expect(contexts).toHaveLength(2)
  expect(contexts[0]).toBe(serverContext)
  expect(contexts[1]).toBeUndefined()
})

test('applications can include the reader in their own extra without changing requestContext lookup', () => {
  const { loaders } = createRequestContext()
  const createStore = defineStore({
    middleware: (defaults, context) => defaults({ thunk: { extraArgument: { context, service: 'library' } } }),
  })
  const store = createStore({ pathname: '/', pattern: '/' }, undefined, loaders)
  const extra = store.dispatch((_dispatch, _getState, extra) => extra)

  expect(extra.context).toBe(loaders)
  expect(extra.service).toBe('library')
  expect(requestContext({ extra })).toBeUndefined()
})

test('prepareHeaders reads a credential without exposing it in Redux state, actions or HTML', async () => {
  const authorization = vi.fn<(header: string | null) => void>()
  const membersApi = createApi({
    reducerPath: 'membersApi',
    baseQuery: fetchBaseQuery({
      baseUrl: 'https://service.example.com',
      prepareHeaders(headers, api) {
        const token = requestContext(api)?.get(serviceToken)
        if (token) headers.set('Authorization', `Bearer ${token}`)
      },
      async fetchFn(request) {
        authorization(request.headers.get('Authorization'))
        return Response.json(['Ada', 'Grace'])
      },
    }),
    endpoints: (build) => ({
      getMembers: build.query<string[], string>({ query: (project) => `projects/${project}/members` }),
    }),
  })

  const actions: unknown[] = []
  const observe: Middleware = () => (next) => (action) => {
    actions.push(action)
    return next(action)
  }

  const createStore = defineStore({
    middleware: (defaults) => defaults().concat(observe),
    apis: [membersApi],
  })
  type MembersStore = ReturnType<typeof createStore>

  let loaderState: unknown

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        loader: async ({ store }: LoaderArgs<{}, MembersStore>) => {
          const { data = [] } = await store.dispatch(membersApi.endpoints.getMembers.initiate('alpha'))
          loaderState = store.getState()

          return { members: data }
        },
        default: ({ data }) => createElement('p', null, data.members.join(', ')),
      },
    },
    createStore,
    [({ context }) => context.set(serviceToken, 'demo-token')],
  )

  const html = await (await handle(new Request('https://example.com/'))).text()

  expect(html).toContain('<p>Ada, Grace</p>')
  expect(authorization).toHaveBeenCalledWith('Bearer demo-token')
  expect(JSON.stringify(loaderState)).not.toContain('demo-token')
  expect(JSON.stringify(actions)).not.toContain('demo-token')
  expect(html).not.toContain('demo-token')
})
