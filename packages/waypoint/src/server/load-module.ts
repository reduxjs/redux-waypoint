import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'

import { observeRecord } from '../modules/promise-reader'

/**
 * Start the loader now, even if React never renders its route. Observe the result if it arrives after the
 * request ends. A missing or synchronous loader needs no extra await. Report both synchronous and asynchronous
 * failures as rejected promises.
 */
export function startModuleLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
): ObservedRecord | Promise<ObservedRecord> {
  /** Check for a plain record before observing its fields. A different return type is a loader error. */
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
