export interface Deferred<Value> {
  promise: Promise<Value>
  resolve(value: Value): void
}

/** A result that another stage of the render pipeline completes. */
export function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise
  })

  return { promise, resolve }
}
