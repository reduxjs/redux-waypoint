import type { ModuleSelector } from '../../src/modules/selection'

import { setImmediate } from 'node:timers/promises'
import { expect, test } from 'vitest'

import { createRouteSelection } from '../../src/internal/selection'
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
    params: { id: '42' },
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
  const select: ModuleSelector<ReturnType<typeof store.getState>> = (_state, { loaderData, params }) => ({
    label: params.id + '-' + loaderData.name,
  })

  const first = createRouteSelection({
    ...common,
    select,
    params: { id: 'A' },
    loaderData: { name: 'one' },
    data: { label: 'A-one' },
  })
  const second = createRouteSelection({
    ...common,
    select,
    params: { id: 'B' },
    loaderData: { name: 'two' },
    data: { label: 'B-two' },
  })
  expect(first.getSnapshot()).toEqual({ status: 'ready', data: { label: 'A-one' } })
  expect(second.getSnapshot()).toEqual({ status: 'ready', data: { label: 'B-two' } })
})
