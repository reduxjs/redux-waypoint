import type { LoaderArgs } from '../module-types'

type Loader<AppStore> = (args: LoaderArgs<unknown, AppStore>) => unknown

type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/**
 * Keep the raw loader record and await each of its own fields for rendering. Nested
 * objects and arrays pass through by reference. Their promises are owned by the caller.
 */
export async function loadModuleData<AppStore>(
  file: string,
  loader: Loader<AppStore> | undefined,
  args: LoaderArgs<unknown, AppStore>,
): Promise<ModuleData> {
  if (loader === undefined) return { data: {}, loaderData: {} }

  const loaderData = await loader(args)
  if (!isPlainRecord(loaderData)) throw new TypeError(`Loader for "${file}" must return a plain record.`)

  // Read each field inside its own async callback so even a throwing getter allows the
  // remaining fields to be observed. All top-level fields are required before rendering.
  const entries = await Promise.all(
    Reflect.ownKeys(loaderData).map(async (key) => [key, await loaderData[key]] as const),
  )

  return { data: Object.fromEntries(entries), loaderData }
}
