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
  const { controller } = createNavigationController(store, () => shown.resolve(), initial)

  return { store, initial, controller, shown, fallback }
}

const next = new URL('https://example.org/next')

function destination(url = next): Destination {
  return {
    url,
    model: { root: 'Next page', route: { pathname: url.pathname, pattern: url.pathname }, modules: [], changes: {} },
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
