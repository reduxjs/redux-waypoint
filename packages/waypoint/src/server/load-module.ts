import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs, SelectArgs } from '../module-types'
import type { PromiseReader } from './promise-reader'

import { TrackedPromise } from './promise-reader'

export { createPromiseReader } from './promise-reader'

type Loader<AppStore> = (args: LoaderArgs<unknown, AppStore>) => unknown
type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }
type PlainRecord = Record<PropertyKey, unknown>
type ReadableStore = Pick<Store, 'getState' | 'subscribe'>
type Field = readonly [PropertyKey, unknown]

type SelectorContext = SelectArgs<{ loader: () => Record<string, unknown> }>
type ModuleSelector<State> = (state: State, context: SelectorContext) => unknown

function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== 'object') return false

  const prototype = Object.getPrototypeOf(value)

  return prototype === null || prototype === Object.prototype
}

/** Snapshot own fields once. Observe every top-level thenable immediately, even if another
 * getter throws or a selector never uses the field. Nested values belong to the module.
 */
function observeFields(record: PlainRecord, reader: PromiseReader): Field[] {
  return Reflect.ownKeys(record).map((key) => {
    try {
      const value = record[key]
      return [key, reader.track(value) ?? value]
    } catch (error) {
      return [key, TrackedPromise.rejected(error)]
    }
  })
}

/** With no selector all fields are required, including fields the component never reads. */
function defaultProjection(fields: Field[], loaderData: PlainRecord): ModuleData | Promise<ModuleData> {
  const entries = fields.map(([key, value]) =>
    value instanceof TrackedPromise
      ? value.promise.then((resolved) => [key, resolved] as const)
      : ([key, value] as const),
  )
  const finish = (values: readonly Field[]) => ({ data: Object.fromEntries(values), loaderData })

  if (entries.every((entry): entry is Field => !(entry instanceof Promise))) return finish(entries)

  return Promise.all(entries).then(finish)
}

type Snapshot = { loaderData: PlainRecord; fields: Field[] }
type Selection = ModuleData | Set<TrackedPromise>

/** A selected top-level thenable is a dependency even when select returns it without calling read. */
function evaluateSelection(
  file: string,
  select: () => unknown,
  reader: PromiseReader,
  { loaderData, fields }: Snapshot,
): Selection {
  const pending = new Set<TrackedPromise>()
  let selected: unknown

  try {
    selected = select()
  } catch (error) {
    if (error instanceof TrackedPromise) return pending.add(error)
    throw error
  }

  let entries: Field[] | undefined

  if (selected === loaderData) entries = fields
  else if (isPlainRecord(selected)) entries = observeFields(selected, reader)

  if (reader.track(selected) || !entries) {
    throw new TypeError(`Selector for "${file}" must return a plain record synchronously.`)
  }

  const ready: Field[] = []
  for (const [key, value] of entries) {
    try {
      ready.push([key, value instanceof TrackedPromise ? value.read() : value])
    } catch (error) {
      if (!(error instanceof TrackedPromise)) throw error
      pending.add(error)
    }
  }

  return pending.size ? pending : { data: Object.fromEntries(ready), loaderData }
}

/** Wait only for the current selection. Each dependency or Redux change re-runs select
 * against fresh state. Replacing listeners keeps stale promises from reviving an old result.
 */
function waitForSelection(
  initial: Set<TrackedPromise>,
  evaluate: () => Selection,
  store: ReadableStore,
  signal: AbortSignal,
): Promise<ModuleData> {
  return new Promise((resolve, reject) => {
    let complete = false
    let listeners: (() => void)[] = []
    let lastState = store.getState()

    const unsubscribe = store.subscribe(() => {
      const state = store.getState()
      if (Object.is(state, lastState)) return
      lastState = state
      retry()
    })

    signal.addEventListener('abort', abort, { once: true })

    function clearDependencies() {
      for (const detach of listeners) detach()
      listeners = []
    }

    function cleanup() {
      complete = true
      clearDependencies()
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }

    function abort() {
      cleanup()
      reject(signal.reason)
    }

    function watch(dependencies: Set<TrackedPromise>) {
      listeners = [...dependencies].map((dependency) => dependency.subscribe(retry))
    }

    function retry() {
      if (complete) return
      clearDependencies()

      try {
        const next = evaluate()
        if (next instanceof Set) watch(next)
        else {
          cleanup()
          resolve(next)
        }
      } catch (error) {
        cleanup()
        reject(error)
      }
    }

    if (signal.aborted) abort()
    else watch(initial)
  })
}

/** Start the loader and observe its raw fields before projecting any matched module.
 * The returned function can select from Redux after all matched loaders have started.
 */
export function prepareModuleData<AppStore extends ReadableStore>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
  reader: PromiseReader,
  signal: AbortSignal,
) {
  function snapshot(loaderData: unknown) {
    if (!isPlainRecord(loaderData)) throw new TypeError(`Loader for "${file}" must return a plain record.`)
    return { loaderData, fields: observeFields(loaderData, reader) }
  }

  let work: Snapshot | Promise<Snapshot>
  try {
    const result = loader === undefined ? {} : loader(args)
    const dependency = reader.track(result)

    // Keep the settled raw snapshot available synchronously when a selector is checked again.
    if (dependency) {
      work = dependency.promise.then((value) => {
        const ready = snapshot(value)
        work = ready
        return ready
      })
    } else {
      work = snapshot(result)
    }
  } catch (error) {
    work = Promise.reject(error)
  }

  return (select?: ModuleSelector<ReturnType<AppStore['getState']>>): ModuleData | Promise<ModuleData> => {
    function project(snapshot: Snapshot): ModuleData | Promise<ModuleData> {
      signal.throwIfAborted()
      if (select === undefined) return defaultProjection(snapshot.fields, snapshot.loaderData)

      const context = { params: args.params, loaderData: snapshot.loaderData, read: reader.read }
      const pick = () => select(args.store.getState(), context)
      const evaluate = () => evaluateSelection(file, pick, reader, snapshot)
      const result = evaluate()

      return result instanceof Set ? waitForSelection(result, evaluate, args.store, signal) : result
    }

    try {
      return work instanceof Promise ? work.then(project) : project(work)
    } catch (error) {
      return Promise.reject(error)
    }
  }
}
