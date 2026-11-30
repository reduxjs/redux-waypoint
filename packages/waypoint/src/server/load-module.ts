import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs } from '../module-types'
import type { ObservedRecord, PromiseReader } from '../promise-reader'
import type { ModuleSelector } from './module-selection'

import { observeRecord } from '../promise-reader'
import { projectModule } from './module-selection'

export { createPromiseReader } from '../promise-reader'

type Loader<AppStore> = (args: LoaderArgs<unknown, AppStore>) => unknown

/** One loader invocation per matched filename. Once settled, its raw snapshot is
 * available synchronously to every subsequent projection, including on render retries.
 */
export type LoaderExecution = () => ObservedRecord | Promise<ObservedRecord>

export function startModuleLoader<AppStore>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
  reader: PromiseReader,
): LoaderExecution {
  function snapshot(value: unknown) {
    const record = observeRecord(value, reader)
    if (!record) throw new TypeError(`Loader for "${file}" must return a plain record.`)
    return record
  }

  let record: ObservedRecord | Promise<ObservedRecord>
  try {
    const result = loader ? loader(args) : {}
    const dependency = reader.track(result)
    if (dependency) {
      record = dependency.promise.then((value) => {
        record = snapshot(value)
        return record
      })
    } else {
      record = snapshot(result)
    }
  } catch (error) {
    record = Promise.reject(error)
  }

  return () => record
}

/** Start loaders before evaluating any selector, so every matched module can dispatch
 * and start asynchronous work independently.
 */
export function prepareModuleData<AppStore extends Pick<Store, 'getState' | 'subscribe'>>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
  reader: PromiseReader,
  signal: AbortSignal,
) {
  const load = startModuleLoader(file, loader, args, reader)
  const context = { file, reader, params: args.params, store: args.store, signal }

  return (select?: ModuleSelector<ReturnType<AppStore['getState']>>) => projectModule(load(), select, context)
}
