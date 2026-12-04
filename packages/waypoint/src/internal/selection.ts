import type { Store } from '@reduxjs/toolkit'

import type { ParsedInputs } from '../modules/module-types'
import type { TrackedPromise } from '../modules/promise-reader'
import type { ModuleSelector, SelectionContext } from '../modules/selection'
import type { DocumentState } from '../store'

import { createPromiseReader, observeRecord } from '../modules/promise-reader'
import { equalFields, SelectionObserver } from '../modules/selection'

export type { InputSchemas, ParsedInputs } from '../modules/module-types'
export type { ModuleSelector } from '../modules/selection'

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

type RouteInputs<State extends DocumentState, Inputs extends ParsedInputs> = SelectionContext<State, Inputs> & {
  select: ModuleSelector<State, Inputs>
  loaderData: Fields
  data: Fields
  snapshot: State | undefined
}

/** One reached route, with fixed params and raw loader data. Hydration can replay exactly
 * what SSR rendered, even when a previously hydrated ancestor has changed the live store.
 */
export function createRouteSelection<State extends DocumentState, Inputs extends ParsedInputs>({
  file,
  select,
  inputs,
  loaderData,
  data,
  snapshot,
  store,
  reader,
}: RouteInputs<State, Inputs>) {
  const record = observeRecord(loaderData, reader)
  if (!record) throw new Error('Expected a decoded loader record.')
  const source = new SelectionObserver(select, record, { file, store, reader, inputs })
  const initial: Ready = { status: 'ready', data }
  let lastReady: Ready | undefined

  function pendingProjection(available: Fields | undefined) {
    // Hydration may receive a projection before its raw dependencies.
    if (snapshot && sameStoreSnapshot(store.getState(), snapshot)) return initial

    // A background update can add work while all previously displayed fields are still usable.
    if (lastReady && available && Reflect.ownKeys(available).length && equalFields(lastReady.data, available)) {
      return lastReady
    }
  }

  function getSnapshot(): RouteSnapshot {
    const current = source.getSnapshot()
    switch (current.status) {
      case 'ready': {
        const previous = lastReady ?? initial
        lastReady = equalFields(previous.data, current.value.data)
          ? previous
          : { status: 'ready', data: current.value.data }
        return lastReady
      }
      case 'pending':
        lastReady = pendingProjection(current.available)
        return lastReady ?? current
      case 'failed':
        lastReady = undefined
        return failed
    }
  }

  return { subscribe: source.subscribe, getSnapshot, getServerSnapshot: () => initial }
}

export { parseComponentInputs, serializeComponentInputs } from '../modules/component-inputs'
