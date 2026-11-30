type Outcome = { ok: true; value: unknown } | { ok: false; error: unknown }

/** A pending read identifies its dependency without exposing or modifying the author's thenable.
 * Listeners can detach even if a superseded dependency never settles.
 */
export class TrackedPromise {
  readonly promise: Promise<unknown>
  private outcome?: Outcome
  private listeners = new Set<() => void>()

  constructor(promise: Promise<unknown>) {
    this.promise = promise
    void promise.then(
      (value) => this.settle({ ok: true, value }),
      (error: unknown) => this.settle({ ok: false, error }),
    )
  }

  /** A throwing field getter has already failed when its record is inspected. */
  static rejected(error: unknown): TrackedPromise {
    const dependency = new TrackedPromise(Promise.reject(error))
    dependency.outcome = { ok: false, error }
    return dependency
  }

  read(): unknown {
    if (!this.outcome) throw this
    if (!this.outcome.ok) throw this.outcome.error
    return this.outcome.value
  }

  subscribe(retry: () => void): () => void {
    this.listeners.add(retry)
    return () => this.listeners.delete(retry)
  }

  private settle(outcome: Outcome) {
    this.outcome = outcome
    for (const retry of this.listeners) retry()
    this.listeners.clear()
  }
}

/** Promise status belongs to one request. Native resolution assimilates a foreign thenable
 * using its original receiver and the then method we already read.
 */
export function createPromiseReader() {
  const cache = new WeakMap<object, TrackedPromise>()

  function track(value: unknown): TrackedPromise | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return

    const existing = cache.get(value)
    if (existing) return existing

    const then: unknown = Reflect.get(value, 'then')
    if (typeof then !== 'function') return

    const promise = Promise.resolve({ then: (...callbacks: unknown[]) => Reflect.apply(then, value, callbacks) })
    const dependency = new TrackedPromise(promise)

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
