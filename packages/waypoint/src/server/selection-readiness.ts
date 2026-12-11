import type { ParsedInputs } from '../modules/module-types'
import type { ObservedRecord, RecordField } from '../modules/promise-reader'
import type { ModuleSelector, SelectionContext, SelectionFields, SelectionResult } from '../modules/selection-observer'

import { InvalidComponentProps } from '../modules/component-protocol'
import { TrackedPromise } from '../modules/promise-reader'
import { SelectionObserver } from '../modules/selection-observer'
import { waitForRequestWork } from './request-work'

type ProjectionContext<State, Inputs extends ParsedInputs> = SelectionContext<State, Inputs> & {
  signal: AbortSignal
  producer?: string
}

/** These fields were selected from this exact Redux snapshot. */
type ReadySelection<State> = { status: 'ready'; fields: SelectionFields; state: State; record: ObservedRecord }

export type FailedSelection = { status: 'failed'; error: unknown; producer?: string | undefined }
export type SettledSelection<State> = ReadySelection<State> | FailedSelection

/** Repeated reads of a pending projection share its promise. */
export type ModuleReadiness<State> = { status: 'pending'; work: Promise<SelectionFields> } | SettledSelection<State>

/** Keep provenance attached while asynchronous projection runs, then expose the original rejection. */
class ProjectionFailure {
  constructor(
    readonly error: unknown,
    readonly producer?: string,
  ) {}
}

/** Without a selector the required fields never change, so they can resolve together once. */
function defaultProjection(
  { raw, fields }: ObservedRecord,
  signal: AbortSignal,
): SelectionFields | Promise<SelectionFields> {
  const toSelectionFields = (resolved: readonly RecordField[]) => ({
    data: Object.fromEntries(resolved),
    loaderData: raw,
  })

  const resolving = fields.map(([key, value]) => {
    if (!(value instanceof TrackedPromise)) return [key, value] as const

    return waitForRequestWork(value.promise, signal).then(
      (resolved) => [key, resolved] as const,
      (error: unknown) => {
        throw new ProjectionFailure(error, value.producer)
      },
    )
  })

  if (resolving.every((field): field is RecordField => !(field instanceof Promise))) {
    return toSelectionFields(resolving)
  }

  return Promise.all(resolving).then(toSelectionFields)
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

  /** Recheck a settled selection if Redux state has changed since it ran. */
  current(): ModuleReadiness<State> {
    const state = this.context.store.getState()
    const previous = this.readiness

    if (previous) {
      // A pending selection already subscribes to changes. Once it's settled, reuse it until its selector has a
      // new store snapshot to read.
      const stillCurrent = previous.status === 'pending' || !this.select || Object.is(this.selectedState, state)
      if (stillCurrent) return previous
    }

    this.selectedState = state
    const work = this.project()

    if (work instanceof Promise) {
      const pending = work.then(
        (fields) => {
          this.settle(this.ready(fields))
          return fields
        },
        (reason: unknown) => {
          const failure = reason instanceof ProjectionFailure ? reason : new ProjectionFailure(reason)
          this.settle({ status: 'failed', error: failure.error, producer: failure.producer })
          throw failure.error
        },
      )
      // A selection may fail before React reaches the route that reads its work.
      void pending.catch(() => {})
      this.readiness = { status: 'pending', work: pending }
    } else {
      this.readiness = this.ready(work)
    }

    return this.readiness
  }

  private ready(fields: SelectionFields): ReadySelection<State> {
    if (this.record instanceof Promise) throw new Error('The loader record must settle before its projection.')

    return { status: 'ready', fields, state: this.selectedState, record: this.record }
  }

  private settle(result: SettledSelection<State>) {
    this.readiness = result
    this.onSettle?.(result)
  }

  /**
   * Wait only if the loader is asynchronous. Turn a synchronous exception into a rejection so both kinds of
   * failure use the same error path.
   */
  private project(): SelectionFields | Promise<SelectionFields> {
    try {
      if (this.record instanceof Promise) {
        return waitForRequestWork(this.record, this.context.signal).then(
          (record) => {
            // Keep the observed raw fields available synchronously for future selections.
            this.record = record
            return this.projectRecord(record)
          },
          (error: unknown) => {
            // Loading rejected props again can't help, so their failure has no producer to retry.
            const producer =
              error instanceof InvalidComponentProps ? undefined : (this.context.producer ?? this.context.file)
            throw new ProjectionFailure(error, producer)
          },
        )
      }

      return this.projectRecord(this.record)
    } catch (error) {
      return Promise.reject(error)
    }
  }

  /** Run the selector when the module has one. Otherwise resolve all the record's top-level fields. */
  private projectRecord(record: ObservedRecord): SelectionFields | Promise<SelectionFields> {
    const { store, signal } = this.context
    signal.throwIfAborted()

    const select = this.select
    if (select === undefined) return defaultProjection(record, signal)

    const observer = new SelectionObserver(select, record, this.context)
    this.selectedState = store.getState()

    const initial = observer.getSnapshot()
    if (initial.status === 'ready') return initial.fields
    if (initial.status === 'failed') {
      throw new ProjectionFailure(initial.error, initial.producer)
    }

    return this.waitForSelection(observer)
  }

  /** Follow the selector's current dependencies until it has a result, fails, or selection ends. */
  private waitForSelection(observer: SelectionObserver<State, Inputs>): Promise<SelectionFields> {
    const { store, signal } = this.context

    return new Promise<SelectionFields>((resolve, reject) => {
      const stop = observer.subscribe((result) => {
        // Save the state inside the subscription. Another dispatch could change it before the promise callback
        // runs.
        this.selectedState = store.getState()
        if (result.status !== 'pending') finish(result)
      })

      /** Unsubscribe on both success and failure before resolving or rejecting the wait. */
      function finish(result: Exclude<SelectionResult, { status: 'pending' }>) {
        stop()
        signal.removeEventListener('abort', onAbort)

        if (result.status === 'ready') resolve(result.fields)
        else reject(new ProjectionFailure(result.error, result.producer))
      }

      function onAbort() {
        finish({ status: 'failed', error: signal.reason })
      }

      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) onAbort()
    })
  }
}
