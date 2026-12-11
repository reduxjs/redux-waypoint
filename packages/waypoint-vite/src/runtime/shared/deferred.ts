export interface Deferred<Value> {
  promise: Promise<Value>
  resolve(value: Value | PromiseLike<Value>): void
}

/** A result that another stage of the render pipeline completes. */
export function deferred<Value>(): Deferred<Value> {
  let resolve!: Deferred<Value>['resolve']
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise
  })

  return { promise, resolve }
}
