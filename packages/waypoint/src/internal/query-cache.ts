import type { Reducer, ReducersMapObject, Store, UnknownAction } from '@reduxjs/toolkit'
import type { CombinedState, EndpointDefinitions, UpsertEntriesOptions } from '@reduxjs/toolkit/query'

/**
 * The parts of an RTK Query API that Waypoint uses. Method syntax keeps APIs with specific endpoint and argument
 * types assignable, including React and injected APIs.
 */
export interface QueryApi<ReducerPath extends string = string> {
  readonly reducerPath: ReducerPath
  readonly reducer: Reducer
  readonly endpoints: { readonly [endpointName: string]: { initiate(arg: unknown, options: object): unknown } }
  readonly util: {
    upsertQueryEntries(
      entries: readonly { endpointName: string; arg: unknown; value: unknown }[],
      options: UpsertEntriesOptions,
    ): UnknownAction
    resetApiState(): UnknownAction
  }
}

/** An API slice as RTK Query keeps it in the store. */
type QuerySlice = CombinedState<EndpointDefinitions, string, string>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Recognize an API slice by its shape, so functions of plain state need no API objects. */
export function isQuerySlice(key: string, value: unknown): value is QuerySlice {
  return isRecord(value) && isRecord(value.queries) && isRecord(value.config) && value.config.reducerPath === key
}

// RTK Query's utilities exist only on the API object, and nothing in a store links back to it.
const declaredApis = new WeakMap<Store, readonly QueryApi[]>()

export function registerQueryApis(store: Store, apis: readonly QueryApi[]) {
  declaredApis.set(store, apis)
}

export function queryApisOf(store: Store): readonly QueryApi[] {
  return declaredApis.get(store) ?? []
}

export function assertQueryApisInstalled(reducer: ReducersMapObject | undefined, apis: readonly QueryApi[]) {
  for (const api of apis) {
    if (reducer?.[api.reducerPath] !== api.reducer) {
      throw new Error(`RTK Query API "${api.reducerPath}" must use its reducer at reducer.${api.reducerPath}.`)
    }
  }
}

/** Without its API object, Waypoint has no supported way to deliver an API slice's cache entries. */
export function assertQueryApisDeclared(state: object, apis: readonly QueryApi[]) {
  for (const [key, value] of Object.entries(state)) {
    if (isQuerySlice(key, value) && !apis.some((api) => api.reducerPath === key)) {
      throw new Error(
        `Reducer "${key}" is an RTK Query API. Add it to defineStore's apis option so Waypoint can deliver its cache entries.`,
      )
    }
  }
}
