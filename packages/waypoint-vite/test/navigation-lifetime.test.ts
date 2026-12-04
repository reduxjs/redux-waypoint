import type { Destination } from '../src/runtime/fetch-destination'

import { afterEach, expect, test, vi } from 'vitest'

import { createDefaultStore } from '../../waypoint/src/store'
import { deferred } from '../../waypoint/test/helpers/async'
import { fetchDestination } from '../src/runtime/fetch-destination'
import { createNavigationController } from '../src/runtime/navigation'

vi.mock('../src/runtime/fetch-destination', () => ({ fetchDestination: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function browser() {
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

  const route = { pathname: '/', pattern: '/' }
  const store = createDefaultStore(route, { waypoint: route })
  const initial = new AbortController()
  const shown = deferred<void>()
  const show = vi.fn((_root: unknown, _readComponent: Destination['readComponent']) => shown.resolve())
  const { controller } = createNavigationController(store, show, initial)

  return { store, initial, controller, show, shown, fallback }
}

const next = new URL('https://example.org/next')

function destination(url = next): Destination {
  return {
    url,
    readComponent: undefined,
    model: { root: url.pathname, route: { pathname: url.pathname, pattern: url.pathname }, modules: [], changes: {} },
    updates: new ReadableStream({
      start(controller) {
        controller.close()
      },
    }),
  }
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

test('a superseded response cannot install its component reader with a newer destination', async () => {
  const { controller, show, shown } = browser()
  const earlier = deferred<Destination>()
  const latest = new URL('/latest', next)
  const readLatest = () => 'Latest component'
  vi.mocked(fetchDestination)
    .mockReturnValueOnce(earlier.promise)
    .mockResolvedValueOnce({ ...destination(latest), readComponent: readLatest })

  controller.navigate('/next', false)
  const oldRequest = vi.mocked(fetchDestination).mock.lastCall![1]
  controller.navigate('/latest', false)
  await shown.promise

  expect(oldRequest.aborted).toBe(true)
  expect(show).toHaveBeenCalledExactlyOnceWith('/latest', readLatest)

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
    vi.mocked(fetchDestination).mockResolvedValueOnce(destination())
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
