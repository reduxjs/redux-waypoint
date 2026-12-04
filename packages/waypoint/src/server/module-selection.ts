import type { ParsedInputs } from '../modules/module-types'
import type { ObservedRecord, RecordField } from '../modules/promise-reader'
import type { ModuleData, ModuleSelector, SelectionContext, SelectionResult } from '../modules/selection'

import { TrackedPromise } from '../modules/promise-reader'
import { SelectionObserver } from '../modules/selection'
import { waitForRequestWork } from './request-work'

type ProjectionContext<State, Inputs extends ParsedInputs> = SelectionContext<State, Inputs> & { signal: AbortSignal }

/** `state` is the Redux snapshot that produced `fields`. */
type ReadySelection<State> = { status: 'ready'; fields: ModuleData; state: State; record: ObservedRecord }

export type FailedSelection = { status: 'failed'; error: unknown }
export type SettledSelection<State> = ReadySelection<State> | FailedSelection

/** Repeated reads of a pending projection share its promise. */
export type ModuleReadiness<State> = { status: 'pending'; work: Promise<ModuleData> } | SettledSelection<State>

/** Whether a field entry is available now rather than still awaiting its promise. */
function isResolvedField(field: RecordField | Promise<RecordField>): field is RecordField {
  return !(field instanceof Promise)
}

/** Without a selector the required fields never change, so they can resolve together once. */
function defaultProjection({ raw, fields }: ObservedRecord, signal: AbortSignal): ModuleData | Promise<ModuleData> {
  /** Collect resolved fields into module data alongside the raw loader record. */
  const toModuleData = (resolved: readonly RecordField[]) => ({ data: Object.fromEntries(resolved), loaderData: raw })

  const resolving = fields.map(([key, value]) => {
    if (!(value instanceof TrackedPromise)) return [key, value] as const

    return waitForRequestWork(value.promise, signal).then((resolved) => [key, resolved] as const)
  })

  if (resolving.every(isResolvedField)) return toModuleData(resolving)

  return Promise.all(resolving).then(toModuleData)
}

/**
 * One selection per matched file. While pending, its observer follows the current dependencies.
 * Once settled, the next consumer rechecks the Redux snapshot. Presenting a result at one
 * route node never freezes the selection for another occurrence of the same file.
 */
export class ModuleSelection<State, Inputs extends ParsedInputs = ParsedInputs> {
  private readiness?: ModuleReadiness<State>
  private selectedState: State

  constructor(
    private record: ObservedRecord | Promise<ObservedRecord>,
    private readonly select: ModuleSelector<State, Inputs> | undefined,
    private readonly context: ProjectionContext<State, Inputs>,
    private readonly onSettle?: (result: SettledSelection<State>) => void,
  ) {
    this.selectedState = context.store.getState()
  }

  /** This file's readiness, projecting again when its selector could see a new Redux state. */
  current(): ModuleReadiness<State> {
    const state = this.context.store.getState()
    const previous = this.readiness

    if (previous) {
      // A pending projection is still following its dependencies. A settled one stays
      // current until its selector could see a different Redux state.
      const stillCurrent = previous.status === 'pending' || !this.select || Object.is(this.selectedState, state)
      if (stillCurrent) return previous
    }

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

  /** Pair projected fields with the Redux snapshot and the settled loader record. */
  private ready(fields: ModuleData): ReadySelection<State> {
    if (this.record instanceof Promise) throw new Error('The loader record must settle before its projection.')

    return { status: 'ready', fields, state: this.selectedState, record: this.record }
  }

  /** Keep a settled result and report it through onSettle. */
  private settle(result: SettledSelection<State>) {
    this.readiness = result
    this.onSettle?.(result)
  }

  /** Project the record once the loader settles. A synchronous failure becomes a rejected projection. */
  private project(): ModuleData | Promise<ModuleData> {
    try {
      if (this.record instanceof Promise) {
        return waitForRequestWork(this.record, this.context.signal).then((record) => {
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

  /** Project a settled record through the selector, or resolve its fields when there is none. */
  private projectRecord(record: ObservedRecord): ModuleData | Promise<ModuleData> {
    const { store, signal } = this.context
    signal.throwIfAborted()

    const select = this.select
    if (select === undefined) return defaultProjection(record, signal)

    const observer = new SelectionObserver(select, record, this.context)
    this.selectedState = store.getState()

    const initial = observer.getSnapshot()
    if (initial.status === 'ready') return initial.value
    if (initial.status === 'failed') throw initial.error

    return this.waitForSelection(observer)
  }

  /** Follow a suspended selection until it settles or the selection scope ends. */
  private waitForSelection(observer: SelectionObserver<State, Inputs>): Promise<ModuleData> {
    const { store, signal } = this.context

    return new Promise<ModuleData>((resolve, reject) => {
      const stop = observer.subscribe((result) => {
        // Capture the state behind this result now. Another dispatch can arrive before the promise callbacks run.
        this.selectedState = store.getState()
        if (result.status !== 'pending') finish(result)
      })

      /** Stop following the selection and settle the wait with its result. */
      function finish(result: Exclude<SelectionResult, { status: 'pending' }>) {
        stop()
        signal.removeEventListener('abort', onAbort)

        if (result.status === 'ready') resolve(result.value)
        else reject(result.error)
      }

      /** Reject the wait with the signal's abort reason. */
      function onAbort() {
        finish({ status: 'failed', error: signal.reason })
      }

      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) onAbort()
    })
  }
}
