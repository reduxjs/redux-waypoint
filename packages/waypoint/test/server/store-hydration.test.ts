import type { Middleware, Store, UnknownAction } from '@reduxjs/toolkit'

import { isAction } from '@reduxjs/toolkit'
import { expect, test, vi } from 'vitest'

import { defineStore } from '../../src/index'
import { receiveDocumentUpdates } from '../../src/internal/hydration'
import { readVisits, visits } from '../fixtures/visits'
import { deferred } from '../helpers/async'

const route = { pathname: '/projects/42', pattern: '/projects/:id' }

const createStore = defineStore({
  reducer: {
    visits: visits.reducer,
    draft: (state = '', action: UnknownAction) => {
      if (action.type === 'edit') return 'Edited locally'
      if (action.type === 'undo') return ''
      return state
    },
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
})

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
    expect(browser.getState().waypoint).toBe(initialRoute)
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
