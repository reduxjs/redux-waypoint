import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'

import { observeRecord } from '../modules/promise-reader'

/**
 * Invoke the loader immediately and observe its record, even if the route never renders or
 * the request ends before an asynchronous loader settles. A missing or synchronous loader
 * yields its record directly. Every failure is returned as a rejected promise.
 */
export function startModuleLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
): ObservedRecord | Promise<ObservedRecord> {
  /** Observe the loader's plain record, throwing a TypeError for any other result. */
  function observeLoaderRecord(value: unknown) {
    const record = observeRecord(value, reader)
    if (!record) throw new TypeError(`Loader for "${file}" must return a plain record.`)

    return record
  }

  try {
    const result = loader === undefined ? {} : loader(args)
    const pendingResult = reader.track(result)

    return pendingResult ? pendingResult.promise.then(observeLoaderRecord) : observeLoaderRecord(result)
  } catch (error) {
    return Promise.reject(error)
  }
}
