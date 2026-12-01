import { setImmediate } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'

import { createPromiseReader, observeRecord } from '../../src/modules/promise-reader'
import { SelectionObserver } from '../../src/modules/selection'
import { prepareStore } from '../../src/store'
import { deferred } from '../helpers/async'

const createStore = prepareStore({
  reducer: {
    field: (state = 'title', action: { type: string }) => (action.type === 'choose' ? 'subtitle' : state),
    counter: (state = 0, action: { type: string }) => (action.type === 'increment' ? state + 1 : state),
  },
})

function context() {
  const store = createStore({ pathname: '/42', pattern: '/:id' })
  return { file: 'project', reader: createPromiseReader(), params: { id: '42' }, store }
}

test('only a change to a selected field publishes a new snapshot', () => {
  const inputs = context()
  const key = Symbol('selected')
  const stable = { nested: Promise.resolve('untouched') }
  const record = observeRecord({ stable }, inputs.reader)!
  const observer = new SelectionObserver(
    (state, { loaderData, params }) => ({ [key]: state.field, stable: loaderData.stable, id: params.id }),
    record,
    inputs,
  )
  const initial = observer.getSnapshot()
  const notify = vi.fn()
  const stop = observer.subscribe(notify)
  try {
    inputs.store.dispatch({ type: 'increment' })
    expect(notify).not.toHaveBeenCalled()
    expect(observer.getSnapshot()).toBe(initial)

    inputs.store.dispatch({ type: 'choose' })
    expect(notify).toHaveBeenCalledOnce()
    const current = observer.getSnapshot()
    expect(current).toMatchObject({ status: 'ready', value: { data: { [key]: 'subtitle', id: '42' } } })
    if (current.status !== 'ready') throw new Error('Expected a ready selection')
    expect(current.value.data.stable).toBe(stable)
    expect(current.value.loaderData).toBe(record.raw)
  } finally {
    stop()
  }
})

test.each(['resolve', 'reject'] as const)('detaches superseded dependencies before they %s', async (settle) => {
  const inputs = context()
  const title = deferred<string>()
  const subtitle = deferred<string>()
  const record = observeRecord({ title: title.promise, subtitle: subtitle.promise }, inputs.reader)!
  const select = vi.fn((state: { field: string }) => ({ text: record.raw[state.field] }))
  const observer = new SelectionObserver(select, record, inputs)
  const notify = vi.fn()
  const stop = observer.subscribe(notify)

  inputs.store.dispatch({ type: 'choose' })
  expect(observer.getSnapshot().status).toBe('pending')
  const calls = select.mock.calls.length
  title[settle]('superseded')
  await setImmediate()
  expect(select).toHaveBeenCalledTimes(calls)

  stop()
  inputs.store.dispatch({ type: 'increment' })
  subtitle.resolve('current')
  await setImmediate()
  expect(select).toHaveBeenCalledTimes(calls)

  // A fresh subscriber can read work that settled while the view was unmounted.
  expect(observer.getSnapshot()).toMatchObject({ status: 'ready', value: { data: { text: 'current' } } })
})
