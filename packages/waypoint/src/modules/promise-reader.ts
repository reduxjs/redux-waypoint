type SettledOutcome = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }
type Outcome = { status: 'pending' } | SettledOutcome

/**
 * Let selectors read a promise synchronously without changing the original thenable. While it's pending, `read`
 * throws this tracker so the selector knows what to wait for. A selector can unsubscribe even if the promise
 * never settles.
 */
export class TrackedPromise {
  private outcome: Outcome = { status: 'pending' }
  private listeners = new Set<() => void>()

  constructor(
    readonly promise: Promise<unknown>,
    /** `originalFields` uses this value when rebuilding the loader's raw fields. */
    readonly source: unknown = promise,
    private readonly onSettle?: (dependency: TrackedPromise) => void,
  ) {
    void promise.then(
      (value) => this.settle({ status: 'fulfilled', value }),
      (error: unknown) => this.settle({ status: 'rejected', error }),
    )
  }

  /** Record a failure immediately, for example when reading a field calls a getter that throws. */
  static rejected(error: unknown): TrackedPromise {
    const dependency = new TrackedPromise(Promise.reject(error))
    dependency.outcome = { status: 'rejected', error }
    return dependency
  }

  /** Whether the promise has not settled yet. */
  get pending() {
    return this.outcome.status === 'pending'
  }

  /** Return the value if ready. Throw the tracker while waiting, or the original error if the promise rejected. */
  read(): unknown {
    if (this.outcome.status === 'pending') throw this
    if (this.outcome.status === 'rejected') throw this.outcome.error
    return this.outcome.value
  }

  /** Retry when the promise settles. Unsubscribe if the selector stops using it. */
  subscribe(retry: () => void): () => void {
    this.listeners.add(retry)
    return () => this.listeners.delete(retry)
  }

  /** Save the outcome before waking listeners so they can read it on their next attempt. */
  private settle(outcome: SettledOutcome) {
    this.outcome = outcome

    for (const retry of this.listeners) retry()

    this.listeners.clear()
    this.onSettle?.(this)
  }
}

/** Remember the tracker for each thenable so repeated reads use its original observation of `then`. */
export function createPromiseReader(onSettle?: (dependency: TrackedPromise) => void) {
  const cache = new WeakMap<object, TrackedPromise>()

  /** Create a tracker on the first read of a thenable. Plain values don't need one. */
  function track(value: unknown): TrackedPromise | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return

    const existing = cache.get(value)
    if (existing) return existing

    const then: unknown = Reflect.get(value, 'then')
    if (typeof then !== 'function') return

    // Let Promise resolution call the `then` method we already read, with the original object as `this`.
    const promise = Promise.resolve({ then: (...callbacks: unknown[]) => Reflect.apply(then, value, callbacks) })

    // A foreign thenable may initiate work in then(). Reuse its one observation when
    // passing the raw field onward. Native promises can retain their original identity.
    const isNativePromise = value instanceof Promise && then === Promise.prototype.then
    const dependency = new TrackedPromise(promise, isNativePromise ? value : promise, onSettle)

    cache.set(value, dependency)

    return dependency
  }

  /**
   * Return plain values immediately. For a thenable, return its resolved value, throw its tracker while pending,
   * or rethrow its error.
   */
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

/** Accept plain records, including ones created with `Object.create(null)`. */
function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)

  return prototype === null || prototype === Object.prototype
}

/**
 * Read every own field once, including symbol keys. Observe all top-level thenables even if a getter fails or
 * the selector skips a field. The module handles promises nested inside those fields.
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
 * Use the fields already read from the loader record. A getter that threw becomes a rejected promise. Multiple
 * references to one thenable still share the same promise.
 */
export function originalFields(record: ObservedRecord) {
  return record.fields.map(([key, field]): RecordField => [key, field instanceof TrackedPromise ? field.source : field])
}
