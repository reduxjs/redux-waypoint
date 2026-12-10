type SettledOutcome = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }
type Outcome = { status: 'pending' } | SettledOutcome

/**
 * Let selectors read a promise synchronously without changing the original thenable. While it's pending, `read`
 * throws this tracker so the selector knows what to wait for. A selector can unsubscribe even if the promise
 * never settles.
 */
export class TrackedPromise {
  /** The first server loader that returned this dependency in this delivery. */
  producer?: string
  private outcome: Outcome = { status: 'pending' }
  private listeners = new Set<() => void>()

  constructor(
    readonly promise: Promise<unknown>,
    /** `originalFields` uses this value when rebuilding the loader's raw fields. */
    readonly source: unknown = promise,
    private readonly onSettle?: (dependency: TrackedPromise) => void,
    /** The outcome that the thenable already reports. The promise settles the same way later. */
    settled?: SettledOutcome,
  ) {
    if (settled) this.outcome = settled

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

  get pending() {
    return this.outcome.status === 'pending'
  }

  /** Return the value if ready. Throw the tracker while waiting, or the original error if the promise rejected. */
  read(onReject?: (error: unknown, dependency: TrackedPromise) => void): unknown {
    if (this.outcome.status === 'pending') throw this
    if (this.outcome.status === 'rejected') {
      onReject?.(this.outcome.error, this)
      throw this.outcome.error
    }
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

/**
 * React's thenables report how they settled, as `use()` expects. A Flight chunk whose data has arrived settles while
 * its `then` method runs.
 */
function reportedOutcome(thenable: object): SettledOutcome | undefined {
  const status: unknown = Reflect.get(thenable, 'status')

  if (status === 'fulfilled') return { status, value: Reflect.get(thenable, 'value') }
  if (status === 'rejected') return { status, error: Reflect.get(thenable, 'reason') }
}

/** Remember the tracker for each thenable so repeated reads use its original observation of `then`. */
export function createPromiseReader(onSettle?: (dependency: TrackedPromise) => void) {
  const cache = new WeakMap<object, TrackedPromise>()

  function track(value: unknown): TrackedPromise | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return

    const existing = cache.get(value)
    if (existing) return existing

    const then: unknown = Reflect.get(value, 'then')
    if (typeof then !== 'function') return

    // Call the `then` method we already read, with the original object as `this`. Calling it now, as `use()` does, lets
    // a selector read a value that has already arrived in the same render.
    let fulfill!: (value: unknown) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<unknown>((resolvePromise, rejectPromise) => {
      fulfill = resolvePromise
      reject = rejectPromise
    })

    try {
      Reflect.apply(then, value, [fulfill, reject])
    } catch (error) {
      reject(error)
    }

    // A foreign thenable may initiate work in then(). Reuse its one observation when
    // passing the raw field onward. Native promises can retain their original identity.
    const isNativePromise = value instanceof Promise && then === Promise.prototype.then
    const dependency = new TrackedPromise(promise, isNativePromise ? value : promise, onSettle, reportedOutcome(value))

    cache.set(value, dependency)
    cache.set(promise, dependency)

    return dependency
  }

  /**
   * Return plain values immediately. For a thenable, return its resolved value, throw its tracker while pending,
   * or rethrow its error.
   */
  function read<Value>(value: Value, onReject?: (error: unknown, dependency: TrackedPromise) => void): Awaited<Value> {
    const dependency = track(value)

    // Native Promise resolution has already unwrapped a settled thenable to its final value.
    return (dependency ? dependency.read(onReject) : value) as Awaited<Value>
  }

  return { track, read }
}

export type PromiseReader = ReturnType<typeof createPromiseReader>

type PlainRecord = Record<PropertyKey, unknown>
export type RecordField = readonly [PropertyKey, unknown]

/** Keep the author's record intact, alongside a single observation of each own field. */
export type ObservedRecord = { raw: PlainRecord; fields: RecordField[] }

export function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)

  return prototype === null || prototype === Object.prototype
}

/**
 * Read every own field once, including symbol keys. Observe all top-level thenables even if a getter fails or
 * the selector skips a field. The module handles promises nested inside those fields.
 */
export function observeRecord(
  value: unknown,
  reader: PromiseReader,
  producer?: string,
  onDeferredField?: (key: PropertyKey, value: unknown) => void,
): ObservedRecord | undefined {
  if (!isPlainRecord(value)) return

  const fields = Reflect.ownKeys(value).map((key): RecordField => {
    try {
      const field = value[key]
      const dependency = reader.track(field)
      if (dependency) onDeferredField?.(key, field)
      return [key, dependency ?? field]
    } catch (error) {
      return [key, TrackedPromise.rejected(error)]
    }
  })

  if (producer !== undefined) {
    for (const [, field] of fields) {
      if (field instanceof TrackedPromise) field.producer ??= producer
    }
  }

  return { raw: value, fields }
}

/**
 * Use the fields already read from the loader record. A getter that threw becomes a rejected promise. Multiple
 * references to one thenable still share the same promise.
 */
export function originalFields(record: ObservedRecord) {
  return record.fields.map(([key, field]): RecordField => [key, field instanceof TrackedPromise ? field.source : field])
}
