import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'

import { observeRecord } from '../modules/promise-reader'

/** Invoke the loader immediately. Inspect its record even if the route never renders
 * or the request ends before the outer promise settles.
 */
export function startModuleLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
): ObservedRecord | Promise<ObservedRecord> {
  function snapshot(value: unknown) {
    const record = observeRecord(value, reader)

    if (!record) throw new TypeError(`Loader for "${file}" must return a plain record.`)

    return record
  }

  try {
    const result = loader === undefined ? {} : loader(args)
    const dependency = reader.track(result)

    return dependency ? dependency.promise.then(snapshot) : snapshot(result)
  } catch (error) {
    return Promise.reject(error)
  }
}
