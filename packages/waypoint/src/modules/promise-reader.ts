type SettledOutcome = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }
type Outcome = { status: 'pending' } | SettledOutcome

/**
 * Follows one promise so its result can be read synchronously. A pending read throws the
 * TrackedPromise itself, which identifies the dependency without exposing or modifying the
 * author's thenable. Listeners can detach even if a superseded dependency never settles.
 */
export class TrackedPromise {
  private outcome: Outcome = { status: 'pending' }
  private listeners = new Set<() => void>()

  constructor(
    readonly promise: Promise<unknown>,
    /** The field value that originalFields passes onward in place of this tracker. */
    readonly source: unknown = promise,
    private readonly onSettle?: (dependency: TrackedPromise) => void,
  ) {
    void promise.then(
      (value) => this.settle({ status: 'fulfilled', value }),
      (error: unknown) => this.settle({ status: 'rejected', error }),
    )
  }

  /** A dependency that has already failed, such as a record field whose getter threw when it was observed. */
  static rejected(error: unknown): TrackedPromise {
    const dependency = new TrackedPromise(Promise.reject(error))
    dependency.outcome = { status: 'rejected', error }
    return dependency
  }

  /** Whether the promise has not settled yet. */
  get pending() {
    return this.outcome.status === 'pending'
  }

  /** Return the fulfilled value, or throw the rejection error, or throw this tracker while pending. */
  read(): unknown {
    if (this.outcome.status === 'pending') throw this
    if (this.outcome.status === 'rejected') throw this.outcome.error
    return this.outcome.value
  }

  /** Call retry when the promise settles, returning a function that detaches it. */
  subscribe(retry: () => void): () => void {
    this.listeners.add(retry)
    return () => this.listeners.delete(retry)
  }

  /** Store the settled outcome, then notify the listeners and the onSettle callback. */
  private settle(outcome: SettledOutcome) {
    this.outcome = outcome

    for (const retry of this.listeners) retry()

    this.listeners.clear()
    this.onSettle?.(this)
  }
}

/**
 * Track promises and other thenables for one reader, which owns their status. Each thenable
 * is tracked once, so its `then` method is read only once.
 */
export function createPromiseReader(onSettle?: (dependency: TrackedPromise) => void) {
  const cache = new WeakMap<object, TrackedPromise>()

  /** The tracker for a thenable, created on first sight, or undefined for any other value. */
  function track(value: unknown): TrackedPromise | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return

    const existing = cache.get(value)
    if (existing) return existing

    const then: unknown = Reflect.get(value, 'then')
    if (typeof then !== 'function') return

    // Native resolution assimilates the thenable through the method already read, on its original receiver.
    const promise = Promise.resolve({ then: (...callbacks: unknown[]) => Reflect.apply(then, value, callbacks) })

    // A foreign thenable may initiate work in then(). Reuse its one observation when
    // passing the raw field onward. Native promises can retain their original identity.
    const isNativePromise = value instanceof Promise && then === Promise.prototype.then
    const dependency = new TrackedPromise(promise, isNativePromise ? value : promise, onSettle)

    cache.set(value, dependency)

    return dependency
  }

  /** Read a thenable's result synchronously, throwing its tracker while pending. Other values pass through. */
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

/** Whether the value is an object whose prototype is Object.prototype or null. */
function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)

  return prototype === null || prototype === Object.prototype
}

/**
 * Read each own field of a plain record once, including symbol keys, and track every top-level
 * thenable, even if another getter throws or a selector never uses the field. The module remains
 * responsible for work nested inside these values.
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

/**
 * The record's fields as the author returned them, without reading any getter again. A field
 * whose getter threw becomes a rejected promise, and a thenable shared by several fields keeps
 * one identity.
 */
export function originalFields(record: ObservedRecord) {
  return record.fields.map(([key, field]): RecordField => [key, field instanceof TrackedPromise ? field.source : field])
}
