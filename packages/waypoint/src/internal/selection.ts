import type { Store } from '@reduxjs/toolkit'

import type { TrackedPromise } from '../modules/promise-reader'
import type { ModuleSelector, SelectionContext } from '../modules/selection'
import type { RouteState } from '../store'

import { createPromiseReader, observeRecord } from '../modules/promise-reader'
import { equalFields, SelectionObserver } from '../modules/selection'

export type { ModuleSelector } from '../modules/selection'

type DocumentState = { waypoint: RouteState }
type Fields = Record<string, unknown>
type Ready = { status: 'ready'; data: Fields }
type Pending = { status: 'pending'; dependencies: ReadonlySet<TrackedPromise> }
type RouteSnapshot = Ready | Pending | { status: 'failed' }

const failed = { status: 'failed' } as const

/**
 * React may suspend a new route before it commits a subscription. Give the document one
 * retry promise for the current inputs. Redux changes can make an ancestor omit the route
 * entirely. Track suspended reads weakly. Only committed route subscriptions install
 * listeners that reevaluate their selection when a required field settles.
 */
export function createDocumentReader() {
  let retry: { work: Promise<void>; resolve: () => void; dependencies: WeakSet<TrackedPromise> } | undefined

  function wake() {
    retry?.resolve()
    retry = undefined
  }

  const reader = createPromiseReader((dependency) => {
    if (retry?.dependencies.has(dependency)) wake()
  })

  function waitFor(dependencies: Iterable<TrackedPromise> = []) {
    if (!retry) {
      let resolve!: () => void
      const work = new Promise<void>((done) => {
        resolve = done
      })
      retry = { work, resolve, dependencies: new WeakSet() }
    }
    for (const dependency of dependencies) retry.dependencies.add(dependency)
    return retry.work
  }

  function observeStore(store: Store<unknown>) {
    let previous = store.getState()
    const unsubscribe = store.subscribe(() => {
      const state = store.getState()
      if (!Object.is(previous, state)) {
        previous = state
        wake()
      }
    })
    // A render can suspend before the document's subscription commits.
    wake()
    return () => {
      unsubscribe()
      wake()
    }
  }

  return { ...reader, waitFor, observeStore }
}

export type DocumentReader = ReturnType<typeof createDocumentReader>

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
  snapshot: State | undefined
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
    if (snapshot && sameStoreSnapshot(store.getState(), snapshot)) {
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
    return current
  }

  return { subscribe: source.subscribe, getSnapshot, getServerSnapshot: () => initial }
}
