import type { LoaderArgs } from '../module-types'

type Loader<AppStore> = (args: LoaderArgs<unknown, AppStore>) => unknown

type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

function isThenable(value: unknown): boolean {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  )
}

/**
 * Keep the raw loader result and snapshot its own fields for rendering. Only the outer
 * loader may be asynchronous. Nested objects pass through with their identity intact.
 */
export async function loadModuleData<AppStore>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
): Promise<ModuleData> {
  if (loader === undefined) return { data: {}, loaderData: {} }

  const loaderData = await loader(args)
  if (!isPlainRecord(loaderData)) throw new TypeError(`Loader for "${file}" must return a plain record.`)

  // Read each field once, including getters. Isolate field errors so a bad sibling can't
  // prevent a rejected promise later in the record from receiving a rejection handler.
  const entries = await Promise.all(
    Reflect.ownKeys(loaderData).map(async (key) => {
      const value = loaderData[key]
      if (isThenable(value)) {
        void Promise.resolve(value).catch(() => {})
        throw new TypeError(`Loader for "${file}" returned an unsupported Promise or thenable field "${String(key)}".`)
      }
      return [key, value] as const
    }),
  )

  return { data: Object.fromEntries(entries), loaderData }
}
