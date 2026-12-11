import type { ModuleSelector } from '../../src/modules/selection-observer'

import { setImmediate } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'

import { createPromiseReader, observeRecord, originalFields } from '../../src/modules/promise-reader'
import { startModuleLoader } from '../../src/server/loader-execution'
import { ModuleSelection } from '../../src/server/selection-readiness'
import { defineStore } from '../../src/store'
import { deferred } from '../helpers/async'

const request = new Request('https://example.com/projects')
const makeStore = defineStore({
  reducer: { revision: (state = 0, action: { type: string }) => (action.type === 'refresh' ? state + 1 : state) },
})

function requestArgs() {
  return { request, params: {}, search: {}, store: makeStore({ pathname: '/projects', pattern: '/projects' }) }
}

function prepare(
  loader?: () => unknown,
  args = requestArgs(),
  reader = createPromiseReader(),
  signal = request.signal,
) {
  const record = startModuleLoader('project', loader, args, reader)
  const context = {
    file: 'project',
    reader,
    inputs: { params: args.params, search: args.search },
    store: args.store,
    signal,
  }

  return (select?: ModuleSelector<ReturnType<typeof args.store.getState>>) => {
    const selection = new ModuleSelection(record, select, context, () => {})
    const result = selection.current()

    if (result.status === 'pending') return result.work
    if (result.status === 'failed') throw result.error
    return result.fields
  }
}

test('a request shares observation of an immutable thenable across its modules', async () => {
  const readThen = vi.fn(() => (resolve: (v: string) => void) => resolve('done'))
  const thenable = Object.freeze({
    get then() {
      return readThen()
    },
  })

  const args = requestArgs()
  const tracker = createPromiseReader()

  const project = () => {
    const render = prepare(() => ({ thenable }), args, tracker)

    return render((_, { loaderData, read }) => ({ status: read(loaderData.thenable) }))
  }

  expect(await Promise.all([project(), project()])).toMatchObject([
    { data: { status: 'done' } },
    { data: { status: 'done' } },
  ])
  expect(readThen).toHaveBeenCalledOnce()
  expect(tracker.read(thenable)).toBe('done')
  expect(tracker.read(null)).toBeNull()
})

test('an unused rejected field stays in loaderData without blocking a synchronous selection', async () => {
  const record = { unused: Promise.reject(new Error('Unused')), ready: 7 }
  const render = prepare(() => record)
  const result = render(() => ({ ready: 7 }))

  expect(result).not.toBeInstanceOf(Promise)
  expect(result).toEqual({ data: { ready: 7 }, loaderData: record })

  await setImmediate()
})

test('a pending read switches dependencies on dispatch and ignores superseded rejections', async () => {
  const first = deferred<string>()
  const second = deferred<string>()
  const args = requestArgs()
  const selectState = vi.fn()
  const render = prepare(undefined, args)

  const selecting = render((state, { read }) => {
    selectState(state.revision)

    return { name: read(state.revision === 0 ? first.promise : second.promise) }
  })

  args.store.dispatch({ type: 'unrelated' })
  expect(selectState.mock.calls).toEqual([[0]])

  args.store.dispatch({ type: 'refresh' })
  expect(selectState.mock.calls).toEqual([[0], [1]])

  first.reject(new Error('Superseded'))
  await setImmediate()

  expect(selectState.mock.calls).toEqual([[0], [1]])

  second.resolve('selected')
  expect((await selecting).data).toEqual({ name: 'selected' })

  args.store.dispatch({ type: 'refresh' })
  expect(selectState.mock.calls).toEqual([[0], [1], [1]])
})

test('settling a field returned directly by select reevaluates the selector with current state', async () => {
  const title = deferred<string>()
  const args = requestArgs()
  const selectState = vi.fn()
  const render = prepare(undefined, args)
  const selecting = render((state) => {
    selectState(state.revision)

    return { title: title.promise, revision: state.revision }
  })

  args.store.dispatch({ type: 'refresh' })
  title.resolve('ready')

  expect((await selecting).data).toEqual({ title: 'ready', revision: 1 })
  expect(selectState.mock.calls).toEqual([[0], [1], [1]])
})

test('a pending selection retains its identity and remembers the state of its final evaluation', async () => {
  const { params, search, store } = requestArgs()
  const original = deferred<number>()
  const selection = new ModuleSelection(
    { raw: {}, fields: [] },
    (state) => ({ revision: state.revision || original.promise }),
    { file: 'page', inputs: { params, search }, store, reader: createPromiseReader(), signal: request.signal },
    () => {},
  )

  const pending = selection.current()

  if (pending.status !== 'pending') throw new Error('Expected the original selection to suspend')

  store.dispatch({ type: 'refresh' })
  expect(selection.current()).toBe(pending)

  // Revision 1 finished the selection. Revision 2 arrives before its promise callback.
  store.dispatch({ type: 'refresh' })
  expect((await pending.work).data).toEqual({ revision: 1 })

  const current = selection.current()

  expect(current).toMatchObject({ status: 'ready', fields: { data: { revision: 2 } }, state: store.getState() })
  expect(selection.current()).toBe(current)
})

test('aborting a pending selection detaches its store subscription and promise listeners', async () => {
  const name = deferred<string>()
  const controller = new AbortController()
  const args = requestArgs()
  const subscribe = args.store.subscribe
  const unsubscribed = vi.fn()

  vi.spyOn(args.store, 'subscribe').mockImplementation((listener) => {
    const remove = subscribe(listener)

    return () => {
      remove()
      unsubscribed()
    }
  })

  const select = vi.fn(() => ({ name: name.promise }))
  const render = prepare(undefined, args, createPromiseReader(), controller.signal)
  const selecting = render(select)
  const reason = new Error('Render abandoned')

  controller.abort(reason)
  await expect(selecting).rejects.toBe(reason)
  expect(unsubscribed).toHaveBeenCalledOnce()

  args.store.dispatch({ type: 'refresh' })
  name.resolve('late')
  await setImmediate()

  expect(select).toHaveBeenCalledOnce()
})

test('observes fields from a late outer loader after cancellation without starting a selection', async () => {
  const gate = deferred<{ late: Promise<string> }>()
  const controller = new AbortController()
  const select = vi.fn(() => ({}))
  const render = prepare(() => gate.promise, requestArgs(), createPromiseReader(), controller.signal)
  const selecting = render(select)

  controller.abort(new Error('Canceled'))
  gate.resolve({ late: Promise.reject(new Error('Late field failure')) })

  await expect(selecting).rejects.toThrow('Canceled')

  await setImmediate()
  expect(select).not.toHaveBeenCalled()
})

test.each(['loader', 'field'] as const)(
  'retiring the projection stops waiting on an unresolved %s',
  async (pending) => {
    const gate = deferred<never>()
    const lifetime = new AbortController()
    const args = requestArgs()
    const subscribe = vi.spyOn(args.store, 'subscribe')
    const render = prepare(
      () => (pending === 'loader' ? gate.promise : { value: gate.promise }),
      args,
      createPromiseReader(),
      lifetime.signal,
    )
    const work = render()

    lifetime.abort(new Error('Delivery ended'))
    await expect(work).rejects.toBe(lifetime.signal.reason)
    expect(subscribe).not.toHaveBeenCalled()
  },
)

test('reports a throwing selector result getter while observing a rejected sibling', async () => {
  const failure = new Error('Cannot read title')
  const render = prepare()
  const work = render(() => ({
    get title(): string {
      throw failure
    },
    subtitle: Promise.reject(new Error('Also failed')),
  }))

  await expect(work).rejects.toBe(failure)

  await setImmediate()
})

test('a rejected selected field fails promptly even when another selected field is still pending', async () => {
  const error = new Error('Selection failed')
  const blocked = deferred<string>()
  const rejection = deferred<number>()
  const render = prepare()
  const select = vi.fn(() => ({ name: blocked.promise, count: rejection.promise }))
  const selecting = render(select)

  rejection.reject(error)
  await expect(selecting).rejects.toBe(error)

  const calls = select.mock.calls.length
  blocked.resolve('late')
  await setImmediate()

  expect(select).toHaveBeenCalledTimes(calls)
})

test('rejects async selectors and observes their rejection', async () => {
  const render = prepare()
  const selecting = render(async () => {
    throw new Error('Invalid async selector')
  })

  await expect(selecting).rejects.toThrow(/selector.*plain record synchronously/i)

  await setImmediate()
})

test('presenting raw fields reuses a foreign thenable observation and preserves native promise identity', async () => {
  const native = Promise.resolve('Native')
  const then = vi.fn((resolve: (value: string) => void) => resolve('Observed once'))
  const foreign = { then }
  const record = observeRecord({ native, first: foreign, second: foreign }, createPromiseReader())
  if (!record) throw new Error('Expected an observed record')

  const fields = Object.fromEntries(originalFields(record))

  expect(fields.native).toBe(native)
  expect(fields.first).toBe(fields.second)
  expect(await fields.first).toBe('Observed once')
  expect(then).toHaveBeenCalledOnce()
})
