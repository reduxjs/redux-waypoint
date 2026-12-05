import type { Middleware } from '@reduxjs/toolkit'

import type { Destination } from '../src/runtime/fetch-destination'
import type { StateChanges } from '../src/runtime/model'
import type { ReceivedUpdates } from '../src/runtime/state-updates'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { finishDelivery, refreshDelivery, restoreSlices } from '@reduxjs/waypoint/internal/hydration'
import { afterEach, expect, test, vi } from 'vitest'

import { prepareStore } from '../../waypoint/src/store'
import { visits } from '../../waypoint/test/fixtures/visits'
import { deferred } from '../../waypoint/test/helpers/async'
import { fetchDestination } from '../src/runtime/fetch-destination'
import { createNavigationController } from '../src/runtime/navigation'
import { readStateUpdates } from '../src/runtime/state-updates'

vi.mock('../src/runtime/fetch-destination', () => ({ fetchDestination: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const home = { pathname: '/', pattern: '/' }
const createStore = prepareStore({ reducer: { visits: visits.reducer } })

function browser(store = createStore(home, { waypoint: home, visits: 0 })) {
  const url = new URL('https://example.org/')
  const fallback = deferred<URL>()

  vi.stubGlobal('location', {
    href: url.href,
    origin: url.origin,
    assign: vi.fn(fallback.resolve),
    replace: vi.fn(fallback.resolve),
  })
  vi.stubGlobal('window', { scrollTo: vi.fn() })
  vi.stubGlobal('history', { state: { waypointEntry: 'initial' }, pushState: vi.fn() })
  vi.stubGlobal('scrollX', 0)
  vi.stubGlobal('scrollY', 0)

  const initial = new AbortController()
  const shown = deferred<void>()
  const show = vi.fn((_root: unknown, _readComponent: Destination['readComponent']) => shown.resolve())
  const { controller } = createNavigationController(store, show, initial)

  return { store, initial, controller, show, shown, fallback }
}

const next = new URL('https://example.org/next')

/** Let readers take the frames already queued on their streams. */
function nextTask() {
  return new Promise((resolve) => setTimeout(resolve))
}

function finishedUpdates() {
  return readStateUpdates(
    new ReadableStream<StateChanges>({
      start(controller) {
        controller.close()
      },
    }),
  )
}

function destination(url = next, updates = finishedUpdates(), changes: StateChanges = { slices: {} }): Destination {
  return {
    url,
    readComponent: undefined,
    model: {
      root: url.pathname,
      route: { pathname: url.pathname, pattern: url.pathname },
      modules: [],
      changes,
    },
    updates,
  }
}

/** Receive these update frames before the destination commits. As in fetchDestination, the signal stops reading. */
async function earlyUpdates(signal: AbortSignal, ...frames: StateChanges[]) {
  // The stream stays open, so the delivery is still live after it commits.
  const stream = new ReadableStream<StateChanges>({
    start(controller) {
      for (const frame of frames) controller.enqueue(frame)
    },
  })
  const updates = readStateUpdates(stream, signal)
  await nextTask()

  return updates
}

/** Answer the next fetch with a destination that has already received these update frames. */
function respondWithUpdates(...frames: StateChanges[]) {
  vi.mocked(fetchDestination).mockImplementationOnce(async (url, signal) =>
    destination(url, await earlyUpdates(signal, ...frames)),
  )
}

function refreshedDestination(
  url: URL,
  updates?: ReceivedUpdates,
  changes: StateChanges = { slices: {} },
): Destination {
  const result = destination(url, updates)
  return { ...result, refreshCheckpoint: { state: { waypoint: result.model.route }, changes } }
}

test('the initial delivery stays live until its replacement commits', async () => {
  const { initial, controller, shown } = browser()
  const gate = deferred<Destination>()
  vi.mocked(fetchDestination).mockReturnValueOnce(gate.promise)

  controller.navigate('/next', false)
  expect(initial.signal.aborted).toBe(false)

  gate.resolve(destination())
  await shown.promise
  expect(initial.signal.aborted).toBe(true)
})

test('updates that arrive before a navigation commits are in the state of its first render', async () => {
  const { controller, store, show, shown } = browser()
  let visitsAtRender: number | undefined
  show.mockImplementationOnce(() => {
    visitsAtRender = store.getState().visits
    shown.resolve()
  })
  respondWithUpdates({ slices: { visits: 1 } }, { slices: { visits: 2 } })

  controller.navigate('/next', false)
  await shown.promise

  expect(visitsAtRender).toBe(2)
  expect(store.getState().waypoint).toHaveProperty('delivery')
})

test('a render failure after the store accepts a navigation applies each early update once', async () => {
  const { controller, store, show, fallback } = browser()
  const dispatch = vi.spyOn(store, 'dispatch')
  show.mockImplementationOnce(() => {
    throw new Error('The destination failed to render')
  })
  respondWithUpdates({ slices: { visits: 1 } }, { slices: { visits: 2 } })

  controller.navigate('/next', false)
  expect(await fallback.promise).toEqual(next)
  expect(location.replace).toHaveBeenCalledWith(next)

  // The aborted request stops the reader that the commit attached.
  await nextTask()

  const actions = dispatch.mock.calls.map(([action]) => action)
  expect(actions.filter(restoreSlices.match).map(({ payload }) => payload)).toEqual([
    { slices: { visits: 1 } },
    { slices: { visits: 2 } },
  ])
  expect(actions.filter(finishDelivery.match)).toHaveLength(1)
  expect(store.getState().waypoint).not.toHaveProperty('delivery')
})

test('a superseded response cannot install its component or update readers with a newer destination', async () => {
  const { controller, show, shown } = browser()
  const earlier = deferred<Destination>()
  const readLatest = () => 'Latest component'
  const latest = { ...destination(new URL('/latest', next)), readComponent: readLatest }
  vi.mocked(fetchDestination).mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(latest)

  controller.navigate('/next', false)
  const oldRequest = vi.mocked(fetchDestination).mock.lastCall![1]
  controller.navigate('/latest', false)
  await shown.promise

  expect(oldRequest.aborted).toBe(true)
  expect(show).toHaveBeenCalledExactlyOnceWith('/latest', readLatest, false, latest.updates)

  earlier.resolve({ ...destination(), readComponent: () => 'Earlier component' })
  await earlier.promise

  expect(show).toHaveBeenCalledTimes(1)
})

test('a failed history push keeps the displayed delivery live for document fallback', async () => {
  const { controller, initial, fallback } = browser()
  vi.mocked(fetchDestination).mockResolvedValueOnce(destination())
  vi.mocked(history.pushState).mockImplementationOnce(() => {
    throw new Error('History rejected the push')
  })

  controller.navigate('/next', false)
  const request = vi.mocked(fetchDestination).mock.lastCall![1]

  expect(await fallback.promise).toEqual(next)
  expect(location.assign).toHaveBeenCalledWith(next)
  expect(initial.signal.aborted).toBe(false)
  expect(request.aborted).toBe(true)
})

test('starting another visit during Redux dispatch preserves its pending state', async () => {
  const { controller, store, shown } = browser()
  const later = deferred<Destination>()
  vi.mocked(fetchDestination).mockResolvedValueOnce(destination()).mockReturnValueOnce(later.promise)
  const stop = store.subscribe(() => {
    stop()
    controller.navigate('/later', false)
  })

  controller.navigate('/next', false)
  const first = vi.mocked(fetchDestination).mock.lastCall![1]
  await shown.promise
  expect(store.getState().waypoint.pathname).toBe('/next')
  expect(controller.getSnapshot()).toEqual({ state: 'loading', destination: '/later', action: 'push' })
  expect(first.aborted).toBe(false)

  const idle = deferred<void>()
  const unsubscribe = controller.subscribe(() => {
    if (controller.getSnapshot().state === 'idle') idle.resolve()
  })
  try {
    later.resolve(destination(new URL('/later', next)))
    await idle.promise
    expect(store.getState().waypoint.pathname).toBe('/later')
    expect(first.aborted).toBe(true)
  } finally {
    unsubscribe()
  }
})

test.each(['before', 'after'] as const)(
  'a failure %s reduction retires both deliveries at document fallback',
  async (phase) => {
    const { store, initial, controller, fallback } = browser()
    respondWithUpdates()
    const dispatch = store.dispatch
    vi.spyOn(store, 'dispatch').mockImplementationOnce((action) => {
      if (phase === 'after') dispatch(action)
      throw new Error('Rejected by middleware')
    })

    controller.navigate('/next', false)
    const request = vi.mocked(fetchDestination).mock.lastCall![1]
    expect(await fallback.promise).toEqual(next)
    expect(location.replace).toHaveBeenCalledWith(next)
    expect(initial.signal.aborted).toBe(true)
    expect(request.aborted).toBe(true)
    expect(store.getState().waypoint).not.toHaveProperty('delivery')
  },
)

test('a refresh keeps the page usable and commits without changing history or scroll', async () => {
  const { controller, store, initial, show, shown } = browser()
  const refresh = deferred<Destination>()
  const here = new URL(location.href)
  vi.mocked(fetchDestination).mockReturnValueOnce(refresh.promise)

  controller.revalidate()
  expect(controller.getSnapshot()).toEqual({ state: 'loading', destination: '/', action: 'revalidate' })
  expect(show).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(false)

  const request = vi.mocked(fetchDestination).mock.lastCall![1]
  expect(fetchDestination).toHaveBeenCalledWith(here, request, true)
  refresh.resolve(refreshedDestination(here))
  await shown.promise

  expect(controller.getSnapshot().state).toBe('idle')
  expect(store.getState().waypoint.pathname).toBe('/')
  expect(history.pushState).not.toHaveBeenCalled()
  expect(window.scrollTo).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(true)
})

test('a refresh failure keeps the committed delivery alive', async () => {
  const { controller, initial, show } = browser()
  const gate = deferred<Destination>()
  vi.mocked(fetchDestination).mockReturnValueOnce(gate.promise)
  controller.revalidate()

  gate.reject(new Error('The refresh failed'))
  await gate.promise.catch(() => {})
  expect(show).not.toHaveBeenCalled()
  expect(location.assign).not.toHaveBeenCalled()
  expect(location.replace).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(false)
  expect(controller.getSnapshot().state).toBe('idle')
})

test('a second refresh supersedes the first and a navigation supersedes both', async () => {
  const { controller, show, shown } = browser()
  const first = deferred<Destination>()
  const second = deferred<Destination>()
  const navigation = deferred<Destination>()
  vi.mocked(fetchDestination)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(navigation.promise)

  controller.revalidate()
  const firstRequest = vi.mocked(fetchDestination).mock.lastCall![1]
  controller.revalidate()
  const secondRequest = vi.mocked(fetchDestination).mock.lastCall![1]
  expect(firstRequest.aborted).toBe(true)

  controller.navigate(next.href, false)
  controller.revalidate()
  expect(secondRequest.aborted).toBe(true)
  expect(fetchDestination).toHaveBeenCalledTimes(3)
  expect(controller.getSnapshot()).toEqual({ state: 'loading', destination: '/next', action: 'push' })

  const navigated = destination()
  navigation.resolve(navigated)
  await shown.promise
  const here = new URL('https://example.org/')
  first.resolve(refreshedDestination(here))
  second.resolve(refreshedDestination(here))
  await Promise.all([first.promise, second.promise])

  expect(show).toHaveBeenCalledExactlyOnceWith('/next', undefined, false, navigated.updates)
  expect(history.pushState).toHaveBeenCalledOnce()
})

test('a refresh cannot replace the current page with a different route', async () => {
  const { controller, initial, show } = browser()
  const changed = refreshedDestination(new URL(location.href))
  changed.model.route = { pathname: '/', pattern: '/*' }
  const gate = deferred<Destination>()
  vi.mocked(fetchDestination).mockReturnValueOnce(gate.promise)

  controller.revalidate()
  gate.resolve(changed)
  await gate.promise

  expect(show).not.toHaveBeenCalled()
  expect(location.assign).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(false)
  expect(controller.getSnapshot().state).toBe('idle')
})

const projectsApi = createApi({
  reducerPath: 'projectsApi',
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    getOpenTasks: build.query<number, string>({ queryFn: () => ({ data: 0 }) }),
  }),
})

const createQueryStore = prepareStore({
  reducer: { visits: visits.reducer, [projectsApi.reducerPath]: projectsApi.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(projectsApi.middleware),
  apis: [projectsApi],
})

/** The server's changes after a loader read a project's open task count. */
function openTasks(id: string, count: number): StateChanges {
  const key = `getOpenTasks(${JSON.stringify(id)})`
  return {
    slices: {},
    queries: { projectsApi: { [key]: { status: 'fulfilled', endpointName: 'getOpenTasks', arg: id, data: count } } },
  }
}

test('a navigation applies the query results in its changes and early updates through RTK Query', async () => {
  const store = createQueryStore(home)
  const { controller, shown } = browser(store)
  vi.mocked(fetchDestination).mockImplementationOnce(async (url, signal) =>
    destination(url, await earlyUpdates(signal, openTasks('beta', 4)), openTasks('alpha', 3)),
  )

  controller.navigate('/next', false)
  await shown.promise

  const { select } = projectsApi.endpoints.getOpenTasks
  expect(select('alpha')(store.getState())).toMatchObject({ status: 'fulfilled', data: 3 })
  expect(select('beta')(store.getState())).toMatchObject({ status: 'fulfilled', data: 4 })
})

test('a refresh applies the query results in its checkpoint and early updates through RTK Query', async () => {
  const store = createQueryStore(home)
  const { controller, shown } = browser(store)
  vi.mocked(fetchDestination).mockImplementationOnce(async (url, signal) =>
    refreshedDestination(url, await earlyUpdates(signal, openTasks('beta', 4)), openTasks('alpha', 3)),
  )

  controller.revalidate()
  await shown.promise

  const { select } = projectsApi.endpoints.getOpenTasks
  expect(select('alpha')(store.getState())).toMatchObject({ status: 'fulfilled', data: 3 })
  expect(select('beta')(store.getState())).toMatchObject({ status: 'fulfilled', data: 4 })
})

test('a refresh that the store rejects keeps the page, and the query results it applied stay cached', async () => {
  const dropRefresh: Middleware = () => (next) => (action) => (refreshDelivery.match(action) ? undefined : next(action))
  const createRejectingStore = prepareStore({
    reducer: { visits: visits.reducer, [projectsApi.reducerPath]: projectsApi.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(projectsApi.middleware, dropRefresh),
    apis: [projectsApi],
  })
  const store = createRejectingStore(home)
  const { controller, initial, show } = browser(store)
  const refresh = deferred<Destination>()
  vi.mocked(fetchDestination).mockReturnValueOnce(refresh.promise)

  controller.revalidate()
  const changes = { ...openTasks('alpha', 3), slices: { visits: 99 } }
  refresh.resolve(refreshedDestination(new URL(location.href), undefined, changes))
  await refresh.promise

  expect(show).not.toHaveBeenCalled()
  expect(location.assign).not.toHaveBeenCalled()
  expect(location.replace).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(false)
  expect(controller.getSnapshot().state).toBe('idle')
  expect(store.getState().visits).toBe(0)

  const { select } = projectsApi.endpoints.getOpenTasks
  expect(select('alpha')(store.getState())).toMatchObject({ status: 'fulfilled', data: 3 })
})
