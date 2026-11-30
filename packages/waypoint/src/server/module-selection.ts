import type { Store } from '@reduxjs/toolkit'

import type { SelectArgs } from '../module-types'
import type { ObservedRecord, PromiseReader, RecordField } from '../promise-reader'

import { observeRecord, TrackedPromise } from '../promise-reader'

export type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

type ReadableStore<State = unknown> = Pick<Store<State>, 'getState' | 'subscribe'>
type SelectorContext = SelectArgs<{ loader: () => Record<string, unknown> }>
export type ModuleSelector<State> = (state: State, context: SelectorContext) => unknown

type Selection = { status: 'ready'; value: ModuleData } | { status: 'pending'; dependencies: Set<TrackedPromise> }

/** Without a selector the required fields never change, so they can resolve together once. */
function defaultProjection({ raw, fields }: ObservedRecord): ModuleData | Promise<ModuleData> {
  const entries = fields.map(([key, value]) =>
    value instanceof TrackedPromise
      ? value.promise.then((resolved) => [key, resolved] as const)
      : ([key, value] as const),
  )
  const finish = (values: readonly RecordField[]) => ({ data: Object.fromEntries(values), loaderData: raw })

  if (entries.every((entry): entry is RecordField => !(entry instanceof Promise))) return finish(entries)

  return Promise.all(entries).then(finish)
}

/** Both read() and returning a top-level thenable can introduce a dependency. */
function evaluateSelection(
  file: string,
  select: () => unknown,
  reader: PromiseReader,
  loader: ObservedRecord,
): Selection {
  let selected: unknown
  try {
    selected = select()
  } catch (error) {
    if (error instanceof TrackedPromise) return { status: 'pending', dependencies: new Set([error]) }
    throw error
  }

  const record = selected === loader.raw ? loader : observeRecord(selected, reader)
  if (reader.track(selected) || !record) {
    throw new TypeError(`Selector for "${file}" must return a plain record synchronously.`)
  }

  const pending = new Set<TrackedPromise>()
  const ready: RecordField[] = []
  for (const [key, field] of record.fields) {
    try {
      ready.push([key, field instanceof TrackedPromise ? field.read() : field])
    } catch (error) {
      if (!(error instanceof TrackedPromise)) throw error
      pending.add(error)
    }
  }

  if (pending.size) return { status: 'pending', dependencies: pending }
  return { status: 'ready', value: { data: Object.fromEntries(ready), loaderData: loader.raw } }
}

/** Follow the current dependencies only. A Redux change or settlement may replace the
 * entire selection, so detach the previous listeners before each evaluation.
 */
function followSelection(
  initial: Set<TrackedPromise>,
  evaluate: () => Selection,
  store: ReadableStore,
  signal: AbortSignal,
): Promise<ModuleData> {
  return new Promise((resolve, reject) => {
    let active = true
    let listeners: (() => void)[] = []
    let lastState = store.getState()
    const unsubscribe = store.subscribe(() => {
      const state = store.getState()
      if (Object.is(state, lastState)) return
      lastState = state
      retry()
    })

    function clearDependencies() {
      for (const detach of listeners) detach()
      listeners = []
    }

    function cleanup() {
      active = false
      clearDependencies()
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }

    function abort() {
      cleanup()
      reject(signal.reason)
    }

    function watch(dependencies: Set<TrackedPromise>) {
      listeners = [...dependencies].map((dependency) => dependency.subscribe(retry))
    }

    function retry() {
      if (!active) return
      clearDependencies()
      try {
        const next = evaluate()
        if (next.status === 'pending') {
          watch(next.dependencies)
        } else {
          cleanup()
          resolve(next.value)
        }
      } catch (error) {
        cleanup()
        reject(error)
      }
    }

    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else watch(initial)
  })
}

type ProjectionContext<State> = {
  file: string
  reader: PromiseReader
  params: SelectorContext['params']
  store: ReadableStore<State>
  signal: AbortSignal
}

/** Project the original loader record. A pending selection owns its subscriptions until
 * it settles or the rendering lifetime ends. Plain records keep the synchronous fast path.
 */
export function projectModule<State>(
  record: ObservedRecord | Promise<ObservedRecord>,
  select: ModuleSelector<State> | undefined,
  { file, reader, params, store, signal }: ProjectionContext<State>,
): ModuleData | Promise<ModuleData> {
  function project(record: ObservedRecord) {
    signal.throwIfAborted()
    if (!select) return defaultProjection(record)

    const context = { params, loaderData: record.raw, read: reader.read }
    const evaluate = () => evaluateSelection(file, () => select(store.getState(), context), reader, record)
    const selection = evaluate()

    return selection.status === 'ready'
      ? selection.value
      : followSelection(selection.dependencies, evaluate, store, signal)
  }

  try {
    return record instanceof Promise ? record.then(project) : project(record)
  } catch (error) {
    return Promise.reject(error)
  }
}
