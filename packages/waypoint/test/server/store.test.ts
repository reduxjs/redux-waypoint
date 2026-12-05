import { createElement } from 'react'
import { useDispatch, useSelector, useStore } from 'react-redux'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'
import { finishDelivery, restoreSlices, startDelivery } from '../../src/internal/hydration'
import { prepareStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { readVisits, visits } from '../fixtures/visits'
import { deferred } from '../helpers/async'

const createAppStore = prepareStore({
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
  const handle = createDocumentHandler(
    defineRoutes([route(':name', 'page')]),
    {
      page: {
        loader({ params, store }) {
          if (params.name === 'fail') {
            store.dispatch(visits.actions.increment())
            throw new Error('Failed after dispatch')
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

test('creates no store for HEAD requests, unmatched paths, or unsupported methods', async () => {
  const factory = vi.fn(createAppStore)
  const handle = createDocumentHandler(defineRoutes([index('home')]), { home: { default: () => null } }, factory)

  for (const [method, pathname, status] of [
    ['HEAD', '/', 200],
    ['HEAD', '/missing', 404],
    ['GET', '/missing', 404],
    ['POST', '/', 405],
  ] as const) {
    const response = await handle(new Request(new URL(pathname, 'https://example.com'), { method }))
    expect(response.status).toBe(status)
  }

  expect(factory).not.toHaveBeenCalled()
})

test('rejects application reducers that claim the waypoint state key', () => {
  const reducer = { waypoint: visits.reducer }
  // @ts-expect-error Untyped configuration can supply the reserved reducer key.
  expect(() => prepareStore({ reducer })({ pathname: '/', pattern: '/' })).toThrow(/waypoint/i)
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
  const createStore = prepareStore({ reducer: { visits: visits.reducer, serverCount: (state = 0) => state } })
  const route = { pathname: '/projects/42', pattern: '/projects/:id' }
  const store = createStore(route)
  const delivery = startDelivery(route, { slices: {} })
  store.dispatch(delivery)
  store.dispatch(visits.actions.increment())

  const restored = createStore(route, structuredClone(store.getState()))
  restored.dispatch(restoreSlices(delivery.meta, { slices: { visits: 10, serverCount: 2 } }))
  restored.dispatch(finishDelivery(delivery.meta))

  expect(restored.getState()).toEqual({
    waypoint: { ...route, localEdits: ['visits'], serverSlices: ['serverCount'] },
    visits: 1,
    serverCount: 2,
  })
})
