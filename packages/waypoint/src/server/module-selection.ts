import type { Store } from '@reduxjs/toolkit'

import type { SelectArgs } from '../modules/module-types'
import type { ObservedRecord, PromiseReader, RecordField } from '../modules/promise-reader'

import { observeRecord, TrackedPromise } from '../modules/promise-reader'

type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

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

type ReadySelection<State> = { status: 'ready'; fields: ModuleData; state: State; record: ObservedRecord }

export type FailedSelection = { status: 'failed'; error: unknown }

export type SettledSelection<State> = ReadySelection<State> | FailedSelection

/** Repeated reads of a pending projection share its promise. */
export type ModuleReadiness<State> = { status: 'pending'; work: Promise<ModuleData> } | SettledSelection<State>

/**
 * One selection per matched file. While pending, followSelection tracks its dependencies.
 * Once settled, the next consumer rechecks the Redux snapshot. Presenting a result at one
 * route node never freezes the selection for another occurrence of the same file.
 */
export class ModuleSelection<State> {
  private readiness?: ModuleReadiness<State>
  private selectedState: State

  constructor(
    private record: ObservedRecord | Promise<ObservedRecord>,
    private readonly select: ModuleSelector<State> | undefined,
    private readonly context: ProjectionContext<State>,
    private readonly onSettle: (result: SettledSelection<State>) => void,
  ) {
    this.selectedState = context.store.getState()
  }

  current(): ModuleReadiness<State> {
    const state = this.context.store.getState()
    if (this.readiness?.status === 'pending') return this.readiness
    if (this.readiness && (!this.select || Object.is(this.selectedState, state))) return this.readiness

    this.selectedState = state
    const work = this.project()

    if (work instanceof Promise) {
      this.readiness = { status: 'pending', work }
      void work.then(
        (fields) => this.settle(this.ready(fields)),
        (error: unknown) => this.settle({ status: 'failed', error }),
      )
    } else {
      this.readiness = this.ready(work)
    }

    return this.readiness
  }

  private ready(fields: ModuleData): ReadySelection<State> {
    if (this.record instanceof Promise) throw new Error('The loader record must settle before its projection.')
    return { status: 'ready', fields, state: this.selectedState, record: this.record }
  }

  private settle(result: SettledSelection<State>) {
    this.readiness = result
    this.onSettle(result)
  }

  private project(): ModuleData | Promise<ModuleData> {
    try {
      if (this.record instanceof Promise) {
        return this.record.then((record) => {
          // Keep the observed raw fields available synchronously for future selections.
          this.record = record
          return this.projectRecord(record)
        })
      }

      return this.projectRecord(this.record)
    } catch (error) {
      return Promise.reject(error)
    }
  }

  private projectRecord(record: ObservedRecord) {
    const { file, reader, params, store, signal } = this.context
    signal.throwIfAborted()

    const select = this.select
    if (select === undefined) return defaultProjection(record)

    const args = { params, loaderData: record.raw, read: reader.read }
    const evaluate = () => {
      // A pending selection can retry on a later state. Pin the state that produced
      // the result, even when another dispatch precedes its settlement callback.
      this.selectedState = store.getState()
      return evaluateSelection(file, () => select(this.selectedState, args), reader, record)
    }
    const result = evaluate()
    if (result.status === 'ready') return result.value

    return followSelection(result.dependencies, evaluate, store, signal)
  }
}
