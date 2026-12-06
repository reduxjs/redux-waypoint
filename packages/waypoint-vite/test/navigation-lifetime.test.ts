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
import { DocumentRequired } from '../src/runtime/model'
import { createNavigationController } from '../src/runtime/navigation'
import { readStateUpdates } from '../src/runtime/state-updates'

vi.mock('../src/runtime/fetch-destination', () => ({ fetchDestination: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const home = { pathname: '/', pattern: '/' }
const createStore = prepareStore({ reducer: { visits: visits.reducer } })

function browser(
  store = createStore(home, { waypoint: home, visits: 0 }),
  entryState: object = { waypointEntry: 'initial' },
) {
  const url = new URL('https://example.org/')
  const fallback = deferred<URL>()

  vi.stubGlobal('location', {
    href: url.href,
    origin: url.origin,
    assign: vi.fn(fallback.resolve),
    replace: vi.fn(fallback.resolve),
    reload: vi.fn(() => fallback.resolve(url)),
  })
  vi.stubGlobal('reportError', vi.fn())
  vi.stubGlobal('window', { scrollTo: vi.fn() })
  const browserHistory = {
    state: entryState,
    pushState: vi.fn(),
    replaceState: vi.fn((state: object) => {
      browserHistory.state = state
    }),
  }
  vi.stubGlobal('history', browserHistory)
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

/** Resolve with `'waiting'` if the promise is still pending after the next task, or `'settled'` otherwise. */
function settledYet(promise: Promise<void> | undefined) {
  return Promise.race([promise?.then(() => 'settled'), nextTask().then(() => 'waiting')])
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
  expect(location.reload).not.toHaveBeenCalled()
  expect(initial.signal.aborted).toBe(false)
  expect(controller.getSnapshot().state).toBe('idle')
})

test('a refresh that the server redirects or denies reloads the page', async () => {
  const { controller, show, fallback } = browser()
  vi.mocked(fetchDestination).mockRejectedValueOnce(new DocumentRequired())
  controller.revalidate()

  await fallback.promise
  expect(location.reload).toHaveBeenCalledOnce()
  expect(location.assign).not.toHaveBeenCalled()
  expect(location.replace).not.toHaveBeenCalled()
  expect(show).not.toHaveBeenCalled()
  expect(controller.getSnapshot().state).toBe('idle')
})

test('a redirected or denied refresh keeps the page once the address has changed', async () => {
  const { controller, initial } = browser()
  const gate = deferred<Destination>()
  vi.mocked(fetchDestination).mockReturnValueOnce(gate.promise)
  controller.revalidate()

  location.href = 'https://example.org/#marker'
  gate.reject(new DocumentRequired())
  await gate.promise.catch(() => {})
  expect(location.reload).not.toHaveBeenCalled()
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

/** Answer the next fetch with a destination whose update stream the test ends or breaks. */
function respondWithControlledUpdates() {
  let controller!: ReadableStreamDefaultController<StateChanges>
  const stream = new ReadableStream<StateChanges>({
    start(streamController) {
      controller = streamController
    },
  })
  const received = deferred<ReceivedUpdates>()

  vi.mocked(fetchDestination).mockImplementationOnce(async (url, signal, revalidate) => {
    const updates = readStateUpdates(stream, signal)
    received.resolve(updates)

    return revalidate ? refreshedDestination(url, updates) : destination(url, updates)
  })

  return {
    received: received.promise,
    end: () => controller.close(),
    fail: () => controller.error(new Error('The update stream failed')),
  }
}

test.each([
  ['navigation', 'fails', 'before', 'fail'],
  ['navigation', 'fails', 'after', 'fail'],
  ['navigation', 'ends early', 'after', 'end'],
  ['refresh', 'fails', 'after', 'fail'],
  ['refresh', 'ends early', 'after', 'end'],
] as const)('a %s reloads the page when its update stream %s %s it commits', async (visit, _, when, stop) => {
  const { controller, show, shown, fallback } = browser()
  const updates = respondWithControlledUpdates()

  if (when === 'before') updates[stop]()
  if (visit === 'refresh') controller.revalidate()
  else controller.navigate('/next', false)
  await shown.promise

  // A presented view waits for the frame the server sent ahead of it.
  const waiting = (await updates.received).reached(1)
  if (when === 'after') updates[stop]()
  await fallback.promise

  expect(show).toHaveBeenCalledOnce()
  expect(reportError).toHaveBeenCalledOnce()
  expect(location.reload).toHaveBeenCalledOnce()
  expect(location.assign).not.toHaveBeenCalled()
  expect(location.replace).not.toHaveBeenCalled()
  expect(await settledYet(waiting)).toBe('waiting')
})

test('a navigation reloads the page when a view asks for an update frame after the stream ended without it', async () => {
  const { controller, shown, fallback } = browser()
  const updates = respondWithControlledUpdates()
  controller.navigate('/next', false)
  await shown.promise

  updates.end()
  await nextTask()
  expect(reportError).not.toHaveBeenCalled()

  const waiting = (await updates.received).reached(1)
  await fallback.promise

  expect(reportError).toHaveBeenCalledOnce()
  expect(location.reload).toHaveBeenCalledOnce()
  expect(await settledYet(waiting)).toBe('waiting')
})

test('a failure that repeats after its page reloads only reports the error', async () => {
  const { controller, shown, fallback } = browser()
  const updates = respondWithControlledUpdates()
  controller.revalidate()
  await shown.promise
  updates.fail()
  await fallback.promise
  expect(location.reload).toHaveBeenCalledOnce()

  // The browser keeps the entry's history state through the reload.
  const reloaded = browser(undefined, history.state)
  const repeated = respondWithControlledUpdates()
  reloaded.controller.revalidate()
  await reloaded.shown.promise
  repeated.fail()
  await nextTask()

  expect(reportError).toHaveBeenCalledOnce()
  expect(location.reload).not.toHaveBeenCalled()
})

test.each([
  ['push', false],
  ['replace', true],
] as const)('a failed delivery leaves its page to a %s navigation that is already loading', async (action, replace) => {
  const { controller, shown } = browser()
  const updates = respondWithControlledUpdates()
  controller.navigate('/next', false)
  await shown.promise

  vi.mocked(fetchDestination).mockReturnValueOnce(new Promise(() => {}))
  controller.navigate('/later', replace)
  updates.fail()
  await nextTask()

  expect(reportError).toHaveBeenCalledOnce()
  expect(location.reload).not.toHaveBeenCalled()
  expect(controller.getSnapshot()).toEqual({ state: 'loading', destination: '/later', action })
})

test('a failed delivery reloads its page in place of a pending refresh', async () => {
  const { controller, shown, fallback } = browser()
  const updates = respondWithControlledUpdates()
  controller.navigate('/next', false)
  await shown.promise

  vi.mocked(fetchDestination).mockReturnValueOnce(new Promise(() => {}))
  controller.revalidate()
  const refresh = vi.mocked(fetchDestination).mock.lastCall![1]
  updates.fail()
  await fallback.promise

  expect(location.reload).toHaveBeenCalledOnce()
  expect(refresh.aborted).toBe(true)
  expect(controller.getSnapshot().state).toBe('idle')
})

test('the update stream of a replaced delivery can fail without a report or a reload', async () => {
  const { controller, show, shown } = browser()
  const updates = respondWithControlledUpdates()
  controller.navigate('/next', false)
  await shown.promise

  const replaced = deferred<void>()
  show.mockImplementationOnce(() => replaced.resolve())
  vi.mocked(fetchDestination).mockResolvedValueOnce(destination(new URL('/later', next)))
  controller.navigate('/later', false)
  await replaced.promise

  updates.fail()
  await nextTask()

  expect(reportError).not.toHaveBeenCalled()
  expect(location.reload).not.toHaveBeenCalled()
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
