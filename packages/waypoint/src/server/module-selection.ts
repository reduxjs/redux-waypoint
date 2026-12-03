import type { ObservedRecord, RecordField } from '../modules/promise-reader'
import type { ModuleData, ModuleSelector, SelectionContext, SelectionResult } from '../modules/selection'

import { TrackedPromise } from '../modules/promise-reader'
import { SelectionObserver } from '../modules/selection'

/** The loader can outlive rendering. Settle the request's wait without retaining its
 * projection on an application-owned promise that may never settle.
 */
function waitForLoaderWork<Value>(work: Promise<Value>, signal: AbortSignal) {
  let abort: () => void
  const waiting = new Promise<Value>((resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    void work.then(resolve, reject)
    if (signal.aborted) abort()
  })

  return waiting.finally(() => signal.removeEventListener('abort', abort))
}

/** Without a selector the required fields never change, so they can resolve together once. */
function defaultProjection({ raw, fields }: ObservedRecord, signal: AbortSignal): ModuleData | Promise<ModuleData> {
  const entries = fields.map(([key, value]) =>
    value instanceof TrackedPromise
      ? waitForLoaderWork(value.promise, signal).then((resolved) => [key, resolved] as const)
      : ([key, value] as const),
  )
  const finish = (values: readonly RecordField[]) => ({ data: Object.fromEntries(values), loaderData: raw })

  if (entries.every((entry): entry is RecordField => !(entry instanceof Promise))) return finish(entries)

  return Promise.all(entries).then(finish)
}

type ProjectionContext<State> = SelectionContext<State> & { signal: AbortSignal }
type ReadySelection<State> = { status: 'ready'; fields: ModuleData; state: State; record: ObservedRecord }

export type FailedSelection = { status: 'failed'; error: unknown }
export type SettledSelection<State> = ReadySelection<State> | FailedSelection

/** Repeated reads of a pending projection share its promise. */
export type ModuleReadiness<State> = { status: 'pending'; work: Promise<ModuleData> } | SettledSelection<State>

/**
 * One selection per matched file. While pending, its observer follows the current dependencies.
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
        return waitForLoaderWork(this.record, this.context.signal).then((record) => {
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
    const { store, signal } = this.context
    signal.throwIfAborted()

    const select = this.select
    if (select === undefined) return defaultProjection(record, signal)

    const observer = new SelectionObserver(select, record, this.context)
    this.selectedState = store.getState()
    const initial = observer.getSnapshot()
    if (initial.status === 'ready') return initial.value
    if (initial.status === 'failed') throw initial.error

    return new Promise<ModuleData>((resolve, reject) => {
      const stop = observer.subscribe((result) => {
        // A dispatch can follow settlement before the Promise callback runs.
        this.selectedState = store.getState()
        if (result.status !== 'pending') finish(result)
      })

      function finish(result: Exclude<SelectionResult, { status: 'pending' }>) {
        stop()
        signal.removeEventListener('abort', abort)

        if (result.status === 'ready') resolve(result.value)
        else reject(result.error)
      }

      function abort() {
        finish({ status: 'failed', error: signal.reason })
      }

      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
  }
}
