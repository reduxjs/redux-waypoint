import type { ModuleSelector, SelectionContext } from '../modules/selection'
import type { RouteState } from '../store'

import { observeRecord } from '../modules/promise-reader'
import { equalFields, SelectionObserver } from '../modules/selection'

export type { PromiseReader } from '../modules/promise-reader'
export type { ModuleSelector } from '../modules/selection'
export { createPromiseReader } from '../modules/promise-reader'

type DocumentState = { waypoint: RouteState }
type Fields = Record<string, unknown>
type Ready = { status: 'ready'; data: Fields }
type RouteSnapshot = Ready | { status: 'pending' } | { status: 'failed' }

const pending = { status: 'pending' } as const
const failed = { status: 'failed' } as const

/** defineStore reconstructs waypoint from the URL. The other slices retain their decoded
 * identities until a local action or a later document frame changes them.
 */
function sameStoreSnapshot(current: DocumentState, server: DocumentState) {
  if (current === server) return true
  if (current.waypoint.pathname !== server.waypoint.pathname || current.waypoint.pattern !== server.waypoint.pattern) {
    return false
  }
  return equalFields({ ...current, waypoint: server.waypoint }, server)
}

export type RouteSelection = ReturnType<typeof createRouteSelection>

type RouteInputs<State extends DocumentState> = SelectionContext<State> & {
  select: ModuleSelector<State>
  loaderData: Fields
  data: Fields
  snapshot: State
}

/** One reached route, with fixed params and raw loader data. Hydration can replay exactly
 * what SSR rendered, even when a previously hydrated ancestor has changed the live store.
 */
export function createRouteSelection<State extends DocumentState>({
  file,
  select,
  params,
  loaderData,
  data,
  snapshot,
  store,
  reader,
}: RouteInputs<State>) {
  const record = observeRecord(loaderData, reader)
  if (!record) throw new Error('Expected a decoded loader record.')
  const source = new SelectionObserver(select, record, { file, store, reader, params })
  const initial: Ready = { status: 'ready', data }
  let lastReady: Ready | undefined

  function getSnapshot(): RouteSnapshot {
    const current = source.getSnapshot()
    if (current.status === 'failed') {
      lastReady = undefined
      return failed
    }
    if (current.status === 'ready') {
      const previous = lastReady ?? initial
      lastReady = equalFields(previous.data, current.value.data)
        ? previous
        : { status: 'ready', data: current.value.data }
      return lastReady
    }

    // The raw dependencies can arrive after their already-rendered projection.
    if (sameStoreSnapshot(store.getState(), snapshot)) {
      lastReady = initial
      return initial
    }

    // A background projection may still return every usable field while adding new work.
    // Switching to a different required resource drops its old value from available.
    if (
      lastReady &&
      current.available &&
      Reflect.ownKeys(current.available).length &&
      equalFields(lastReady.data, current.available)
    ) {
      return lastReady
    }
    lastReady = undefined
    return pending
  }

  return { subscribe: source.subscribe, getSnapshot, getServerSnapshot: () => initial }
}
