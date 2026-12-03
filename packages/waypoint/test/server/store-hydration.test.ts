import type { Middleware, Store, UnknownAction } from '@reduxjs/toolkit'

import type { DocumentStore } from '../../src/store'

import { combineReducers, isAction } from '@reduxjs/toolkit'
import { expect, test, vi } from 'vitest'

import { defineStore } from '../../src/index'
import { changedSlices, startDelivery, receiveStateUpdates, withDocumentHydration } from '../../src/internal/hydration'
import { readVisits, visits } from '../fixtures/visits'
import { deferred } from '../helpers/async'

const route = { pathname: '/projects/42', pattern: '/projects/:id' }

const reducers = {
  visits: visits.reducer,
  draft: (state = '', action: UnknownAction) => {
    if (action.type === 'edit') return 'Edited locally'
    if (action.type === 'undo') return ''
    return state
  },
}

const createStore = defineStore({
  reducer: reducers,
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
})

function receiveDocumentUpdates(store: DocumentStore, updates: AsyncIterable<Record<string, unknown>>) {
  const delivery = startDelivery(store.getState().waypoint, {})
  store.dispatch(delivery)
  return receiveStateUpdates(store, updates, delivery.meta)
}

test('later document snapshots update untouched slices and preserve a local edit that was undone', async () => {
  const server = createStore(route)
  const browser = createStore(route, server.getState())
  const initialRoute = browser.getState().waypoint

  const seen = vi.fn(() => browser.getState().visits)
  const unsubscribe = browser.subscribe(seen)

  const firstApplied = deferred<void>()
  const release = deferred<void>()

  async function* updates() {
    yield { visits: 1 }
    firstApplied.resolve()

    await release.promise
    yield { visits: 2, draft: 'Server draft', waypoint: { pathname: '/other', pattern: '/other' }, extra: true }
  }

  const receiving = receiveDocumentUpdates(browser, updates())

  try {
    await firstApplied.promise
    expect(browser.dispatch('readVisits')).toBe(1)

    browser.dispatch({ type: 'edit' })
    browser.dispatch({ type: 'undo' })
    release.resolve()
    await receiving

    expect(browser.getState()).toEqual({ waypoint: route, visits: 2, draft: '' })
    expect(browser.getState().waypoint).toEqual(initialRoute)
    expect(seen.mock.results.map(({ value }) => value)).toContain(2)
    expect(server.getState().visits).toBe(0)
  } finally {
    release.resolve()
    unsubscribe()
  }
})

test('a local edit dispatched by middleware during a server update wins for its slice', async () => {
  const update = { visits: 20 }
  const editBeforeForward: Middleware =
    ({ dispatch }) =>
    (next) =>
    (action) => {
      if (isAction(action) && 'payload' in action && action.payload === update) dispatch(visits.actions.increment())

      return next(action)
    }

  const factory = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (defaults) => defaults().concat(editBeforeForward),
  })
  const browser = factory(route, factory(route).getState())

  async function* updates() {
    yield update
  }

  await receiveDocumentUpdates(browser, updates())

  expect(browser.getState().visits).toBe(1)
})

test.each(['complete', 'fail'] as const)('late document actions are inert after updates %s', async (end) => {
  const browser = createStore(route, createStore(route).getState())
  const dispatch = vi.spyOn<Store, 'dispatch'>(browser, 'dispatch')
  const failure = new Error('Stream ended early')
  let replayFirst!: () => void

  async function* updates() {
    yield { visits: 1 }
    const [first] = dispatch.mock.calls.at(-1)!
    replayFirst = () => browser.dispatch(first)
    yield { visits: 2 }

    if (end === 'fail') throw failure
  }

  const receiving = receiveDocumentUpdates(browser, updates())

  if (end === 'fail') await expect(receiving).rejects.toBe(failure)
  else await receiving

  expect(browser.getState().visits).toBe(2)

  replayFirst()
  expect(browser.getState().visits).toBe(2)
})

test('navigation commits only destination loader changes and retires late document frames', async () => {
  const browser = createStore(route, createStore(route).getState())
  const destination = { pathname: '/projects/7', pattern: '/projects/:id' }
  const server = createStore(destination)
  const beforeLoaders = server.getState()
  const late = deferred<void>()

  async function* updates() {
    await late.promise
    yield { visits: 99, draft: 'Obsolete document' }
  }

  const dispatch = vi.spyOn<Store, 'dispatch'>(browser, 'dispatch')
  const receiving = receiveDocumentUpdates(browser, updates())

  try {
    // During the destination request, the user edits one unrelated slice and one
    // slice also written by a loader. Only the second edit conflicts.
    browser.dispatch({ type: 'edit' })
    browser.dispatch(visits.actions.increment())
    browser.dispatch(visits.actions.increment())

    server.dispatch(visits.actions.increment())

    const changes = changedSlices(beforeLoaders, server.getState())
    expect(changes).toStrictEqual({ visits: 1 })

    const subscriber = vi.fn(() => browser.getState())
    const stop = browser.subscribe(subscriber)

    try {
      const delivery = startDelivery(destination, changes)
      browser.dispatch(delivery)
      dispatch.mockClear()

      expect(subscriber).toHaveBeenCalledOnce()
      expect(browser.getState()).toMatchObject({ waypoint: destination, visits: 1, draft: 'Edited locally' })
    } finally {
      stop()
    }
  } finally {
    late.resolve()
    await receiving
  }

  expect(dispatch).not.toHaveBeenCalled()
  expect(browser.getState()).toMatchObject({ waypoint: destination, visits: 1, draft: 'Edited locally' })
})

test('queued changes and cleanup from one navigation cannot claim another visit to the same URL', async () => {
  const store = createStore(route, createStore(route).getState())
  const dispatch = vi.spyOn<Store, 'dispatch'>(store, 'dispatch')
  const firstVisit = startDelivery(route, {})

  store.dispatch(firstVisit)

  async function* first() {
    yield { visits: 1 }
  }

  await receiveStateUpdates(store, first(), firstVisit.meta)
  const [oldUpdate] = dispatch.mock.calls.at(-2)!
  const [oldFinish] = dispatch.mock.calls.at(-1)!

  const next = { ...route }
  const secondVisit = startDelivery(next, { visits: 2 })
  store.dispatch(secondVisit)

  // Layout effects can dispatch before the new updates iterator starts.
  store.dispatch({ type: 'edit' })
  store.dispatch(oldUpdate)
  store.dispatch(oldFinish)

  expect(store.getState().visits).toBe(2)

  async function* second() {
    yield { visits: 3, draft: 'Late server edit' }
  }

  await receiveStateUpdates(store, second(), secondVisit.meta)
  expect(store.getState()).toEqual({ waypoint: next, visits: 3, draft: 'Edited locally' })

  // Even delayed startup of the old consumer must use the identity captured at commit.
  dispatch.mockClear()
  await receiveStateUpdates(store, first(), firstVisit.meta)
  expect(dispatch).not.toHaveBeenCalled()
})

test('assigning an initial value conveys no slice ownership at commit', () => {
  const server = createStore(route)
  const initial = server.getState()

  server.dispatch({ type: 'edit' })
  server.dispatch({ type: 'undo' })

  expect(changedSlices(initial, server.getState())).toEqual({})
})

test('replays serialized delivery actions from a saved Redux state', async () => {
  const store = createStore(route, createStore(route).getState())
  const initial = structuredClone(store.getState())
  const dispatch = vi.spyOn<Store, 'dispatch'>(store, 'dispatch')

  async function* updates() {
    store.dispatch({ type: 'edit' })
    store.dispatch({ type: 'undo' })

    yield { draft: 'Remote', visits: 1 }
  }

  await receiveDocumentUpdates(store, updates())
  const actions = dispatch.mock.calls.map(([action]) => JSON.parse(JSON.stringify(action)) as UnknownAction)
  const replay = withDocumentHydration(combineReducers({ ...reducers, waypoint: (state = route) => state }))

  const saved = actions.slice(0, -2).reduce((state, action) => replay(state, action), initial)
  const frame = actions.at(-2)!
  const finish = actions.at(-1)!
  const restored = replay(structuredClone(saved), frame)
  expect(restored.visits).toBe(1)
  expect(restored.draft).toBe('')

  replay(restored, finish)
  expect(replay(saved, structuredClone(frame))).toEqual(restored)
  expect(replay(restored, finish)).toEqual(store.getState())
})
