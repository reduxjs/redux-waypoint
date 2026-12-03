type SettledPromise = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }

/** A pending read identifies its dependency without exposing or modifying the author's thenable.
 * Listeners can detach even if a superseded dependency never settles.
 */
export class TrackedPromise {
  readonly promise: Promise<unknown>
  private outcome: { status: 'pending' } | SettledPromise = { status: 'pending' }
  private listeners = new Set<() => void>()

  constructor(
    promise: Promise<unknown>,
    readonly source: unknown = promise,
    private readonly onSettle?: (dependency: TrackedPromise) => void,
  ) {
    this.promise = promise
    void promise.then(
      (value) => this.settle({ status: 'fulfilled', value }),
      (error: unknown) => this.settle({ status: 'rejected', error }),
    )
  }

  /** A throwing field getter has already failed when its record is inspected. */
  static rejected(error: unknown): TrackedPromise {
    const dependency = new TrackedPromise(Promise.reject(error))
    dependency.outcome = { status: 'rejected', error }
    return dependency
  }

  get pending() {
    return this.outcome.status === 'pending'
  }

  read(): unknown {
    if (this.outcome.status === 'pending') throw this
    if (this.outcome.status === 'rejected') throw this.outcome.error
    return this.outcome.value
  }

  subscribe(retry: () => void): () => void {
    this.listeners.add(retry)
    return () => this.listeners.delete(retry)
  }

  private settle(outcome: SettledPromise) {
    this.outcome = outcome

    for (const retry of this.listeners) retry()

    this.listeners.clear()
    this.onSettle?.(this)
  }
}

/** Promise status belongs to one reader. Native resolution assimilates a foreign thenable
 * using its original receiver and the then method we already read.
 */
export function createPromiseReader(onSettle?: (dependency: TrackedPromise) => void) {
  const cache = new WeakMap<object, TrackedPromise>()

  function track(value: unknown): TrackedPromise | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return

    const existing = cache.get(value)
    if (existing) return existing

    const then: unknown = Reflect.get(value, 'then')
    if (typeof then !== 'function') return

    const promise = Promise.resolve({ then: (...callbacks: unknown[]) => Reflect.apply(then, value, callbacks) })

    // A foreign thenable may initiate work in then(). Reuse its one observation when
    // passing the raw field onward. Native promises can retain their original identity.
    const source = value instanceof Promise && then === Promise.prototype.then ? value : promise
    const dependency = new TrackedPromise(promise, source, onSettle)

    cache.set(value, dependency)

    return dependency
  }

  function read<Value>(value: Value): Awaited<Value> {
    const dependency = track(value)
    // Native Promise resolution has already unwrapped a settled thenable to its final value.
    return (dependency ? dependency.read() : value) as Awaited<Value>
  }

  return { track, read }
}

export type PromiseReader = ReturnType<typeof createPromiseReader>

type PlainRecord = Record<PropertyKey, unknown>
export type RecordField = readonly [PropertyKey, unknown]

/** Keep the author's record intact, alongside a single observation of each own field. */
export type ObservedRecord = { raw: PlainRecord; fields: RecordField[] }

function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)

  return prototype === null || prototype === Object.prototype
}

/** Observe every top-level thenable even if another getter throws or a selector never
 * uses the field. The module remains responsible for work nested inside these values.
 */
export function observeRecord(value: unknown, reader: PromiseReader): ObservedRecord | undefined {
  if (!isPlainRecord(value)) return

  const fields = Reflect.ownKeys(value).map((key): RecordField => {
    try {
      const field = value[key]
      return [key, reader.track(field) ?? field]
    } catch (error) {
      return [key, TrackedPromise.rejected(error)]
    }
  })

  return { raw: value, fields }
}

/** Reuse the original values captured by the observation pass. A throwing getter already
 * has a rejected promise, and a shared thenable keeps its identity across fields.
 */
export function originalFields(record: ObservedRecord) {
  return record.fields.map(([key, field]): RecordField => [key, field instanceof TrackedPromise ? field.source : field])
}
