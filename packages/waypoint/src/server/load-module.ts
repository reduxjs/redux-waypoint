import type { LoaderArgs } from '../module-types'

type Loader<AppStore> = (args: LoaderArgs<unknown, AppStore>) => unknown

type Field = readonly [string | symbol, unknown]

type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/** Keep plain values synchronous. Give native Promise resolution the then method we already read. */
function asPromise(value: unknown): Promise<unknown> | undefined {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return
  const then: unknown = Reflect.get(value, 'then')
  if (typeof then === 'function') {
    return Promise.resolve({ then: (...callbacks: unknown[]) => Reflect.apply(then, value, callbacks) })
  }
}

function projectFields(file: string, loaderData: unknown): ModuleData | Promise<ModuleData> {
  if (!isPlainRecord(loaderData)) throw new TypeError(`Loader for "${file}" must return a plain record.`)

  // Read every own field once. A throwing getter must allow later rejected fields to be observed.
  const entries = Reflect.ownKeys(loaderData).map((key) => {
    try {
      const value = loaderData[key]
      const pending = asPromise(value)
      if (pending) return pending.then((resolved) => [key, resolved] as const)
      return [key, value] as const
    } catch (error) {
      return Promise.reject(error)
    }
  })

  const finish = (fields: readonly Field[]) => ({
    data: Object.fromEntries(fields),
    loaderData,
  })
  if (entries.every((entry): entry is Field => !(entry instanceof Promise))) return finish(entries)
  return Promise.all(entries).then(finish)
}

/**
 * Keep the raw loader record and await each own field for rendering. Nested values pass
 * through by reference. Synchronous records stay synchronous so a ready module can render
 * without showing Pending. Failures are observed by the caller along with asynchronous work.
 */
export function loadModuleData<AppStore>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
): ModuleData | Promise<ModuleData> {
  if (loader === undefined) return { data: {}, loaderData: {} }

  try {
    const result = loader(args)
    const pending = asPromise(result)
    if (pending) return pending.then((record) => projectFields(file, record))
    return projectFields(file, result)
  } catch (error) {
    return Promise.reject(error)
  }
}
