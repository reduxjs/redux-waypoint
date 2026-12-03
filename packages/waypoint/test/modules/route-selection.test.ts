import type { ModuleSelector } from '../../src/modules/selection'

import { setImmediate } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'

import { createDocumentReader, createRouteSelection } from '../../src/internal/selection'
import { createPromiseReader } from '../../src/modules/promise-reader'
import { prepareStore } from '../../src/store'
import { deferred } from '../helpers/async'

test('keeps an initial projection only for the inputs that produced it', async () => {
  const createStore = prepareStore({
    reducer: { other: (state = false, action: { type: string }) => action.type === 'switch' || state },
  })

  const route = { pathname: '/projects/42', pattern: '/projects/:id' }
  const snapshot = createStore(route).getState()
  const store = createStore(route, snapshot)

  const first = deferred<string>()
  const second = deferred<string>()
  const loaderData = { first: first.promise, second: second.promise }
  const data = { name: 'First project' }

  const select: ModuleSelector<ReturnType<typeof store.getState>> = (state, { loaderData, read }) => ({
    name: read(state.other ? loaderData.second : loaderData.first),
  })

  const source = createRouteSelection({
    file: 'project.tsx',
    select,
    reader: createPromiseReader(),
    store,
    snapshot,
    inputs: { params: { id: '42' }, search: {} },
    loaderData,
    data,
  })

  expect(source.getSnapshot()).toBe(source.getServerSnapshot())

  store.dispatch({ type: 'switch' })
  expect(source.getSnapshot().status).toBe('pending')

  // A late hydrating position can still replay the original HTML after the store changes.
  expect(source.getServerSnapshot().data).toBe(data)

  first.reject(new Error('Superseded'))
  await setImmediate()

  expect(source.getSnapshot().status).toBe('pending')

  second.resolve('Second project')
  await setImmediate()

  expect(source.getSnapshot()).toEqual({ status: 'ready', data: { name: 'Second project' } })
})

test('separate occurrences of a module select from their own params and raw record', () => {
  const store = prepareStore()({ pathname: '/', pattern: '/' })
  const common = { reader: createPromiseReader(), store, snapshot: store.getState(), file: 'shared' }
  const select: ModuleSelector<ReturnType<typeof store.getState>, { params: { id: string }; search: unknown }> = (
    _state,
    { loaderData, params },
  ) => ({
    label: params.id + '-' + loaderData.name,
  })

  const first = createRouteSelection({
    ...common,
    select,
    inputs: { params: { id: 'A' }, search: {} },
    loaderData: { name: 'one' },
    data: { label: 'A-one' },
  })

  const second = createRouteSelection({
    ...common,
    select,
    inputs: { params: { id: 'B' }, search: {} },
    loaderData: { name: 'two' },
    data: { label: 'B-two' },
  })

  expect(first.getSnapshot()).toEqual({ status: 'ready', data: { label: 'A-one' } })
  expect(second.getSnapshot()).toEqual({ status: 'ready', data: { label: 'B-two' } })
})

test('a Suspense retry observes only required fields from the current Redux state', async () => {
  const createStore = prepareStore({
    reducer: { revision: (state = 0, action: { type: string }) => (action.type === 'revise' ? state + 1 : state) },
  })
  const store = createStore({ pathname: '/', pattern: '/' })
  const reader = createDocumentReader()

  const old = deferred<string>()
  const next = deferred<string>()
  const first = reader.track(old.promise)!
  const second = reader.track(next.promise)!

  const subscribe = vi.spyOn(first, 'subscribe')
  const stop = reader.observeStore(store)

  try {
    const suspended = reader.waitFor([first])

    expect(reader.waitFor([first])).toBe(suspended)
    // React can abandon this render before commit. Waiting adds no presentation listener.
    expect(subscribe).not.toHaveBeenCalled()

    store.dispatch({ type: 'revise' })
    await suspended

    const retry = reader.waitFor([second])
    const woke = vi.fn()
    void retry.then(woke)

    old.reject(new Error('Discarded'))
    await setImmediate()
    expect(woke).not.toHaveBeenCalled()

    next.resolve('Ready')
    await retry

    expect(woke).toHaveBeenCalledOnce()
  } finally {
    stop()
  }
})
