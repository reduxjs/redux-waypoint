import type { Store } from '@reduxjs/toolkit'

import type { ParsedInputs } from '../modules/module-types'
import type { TrackedPromise } from '../modules/promise-reader'
import type { ModuleSelector, SelectionContext } from '../modules/selection'
import type { DocumentState, RouteState } from '../store'

import { createPromiseReader, observeRecord } from '../modules/promise-reader'
import { equalFields, SelectionObserver } from '../modules/selection'

export type { InputSchemas, ParsedInputs } from '../modules/module-types'
export type { ModuleSelector } from '../modules/selection'

export { parseComponentInputs, serializeComponentInputs } from '../modules/component-inputs'

/** The promise that suspended renders throw, and the reads it is waiting on. */
type Retry = { promise: Promise<void>; resolve: () => void; dependencies: WeakSet<TrackedPromise> }

/** A fresh retry promise with its resolver and no awaited reads yet. */
function createRetry(): Retry {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })

  return { promise, resolve, dependencies: new WeakSet() }
}

/**
 * React may suspend a new route before it commits a subscription, so suspended renders share
 * one retry promise for the document instead. It resolves when a read they suspended on settles,
 * or when the Redux state changes, since a change can make an ancestor omit the route entirely.
 * Suspended reads are tracked weakly. Only committed route subscriptions install listeners that
 * reevaluate their selection when a required field settles.
 */
export function createDocumentReader() {
  let retry: Retry | undefined

  /** Let every suspended render try again. */
  function wake() {
    retry?.resolve()
    retry = undefined
  }

  const reader = createPromiseReader((dependency) => {
    if (retry?.dependencies.has(dependency)) wake()
  })

  /** The shared retry promise a suspended render throws, which also resolves when any of these reads settles. */
  function waitFor(dependencies: Iterable<TrackedPromise> = []) {
    retry ??= createRetry()
    for (const dependency of dependencies) retry.dependencies.add(dependency)

    return retry.promise
  }

  /** Wake suspended renders whenever the store's state changes, returning a function that stops observing. */
  function observeStore(store: Store<unknown>) {
    let previous = store.getState()
    const unsubscribe = store.subscribe(() => {
      const state = store.getState()
      if (Object.is(previous, state)) return

      previous = state
      wake()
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

type Fields = Record<string, unknown>
type ReadySnapshot = { status: 'ready'; data: Fields }
type PendingSnapshot = { status: 'pending'; dependencies: ReadonlySet<TrackedPromise> }
type RouteSnapshot = ReadySnapshot | PendingSnapshot | { status: 'failed' }

const failedSnapshot = { status: 'failed' } as const

/** Whether two route states share a pathname and pattern. */
function sameRoute(left: RouteState, right: RouteState) {
  return left.pathname === right.pathname && left.pattern === right.pattern
}

/**
 * Whether the live store still holds the state the server rendered. defineStore reconstructs
 * waypoint from the URL, so compare that slice by its route. The other slices retain their
 * decoded identities until a local action or a later document frame changes them.
 */
function sameStoreSnapshot(current: DocumentState, server: DocumentState) {
  if (current === server) return true
  if (!sameRoute(current.waypoint, server.waypoint)) return false

  return equalFields({ ...current, waypoint: server.waypoint }, server)
}

type ReachedRoute<State extends DocumentState, Inputs extends ParsedInputs> = SelectionContext<State, Inputs> & {
  select: ModuleSelector<State, Inputs>
  loaderData: Fields
  /** The projection the server delivered for this route. */
  data: Fields
  /**
   * The store state the server rendered with. While the live store still matches it,
   * a pending selection keeps presenting the server's data.
   */
  snapshot: State | undefined
}

/**
 * One reached route, with fixed params and raw loader data. Hydration can replay exactly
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
}: ReachedRoute<State, Inputs>) {
  const record = observeRecord(loaderData, reader)
  if (!record) throw new Error('Expected a decoded loader record.')

  const observer = new SelectionObserver(select, record, { file, store, reader, inputs })
  const serverSnapshot: ReadySnapshot = { status: 'ready', data }
  let lastReady: ReadySnapshot | undefined

  /** A ready snapshot that can stay presented while the selection waits on new work. */
  function readyWhilePending(available: Fields | undefined): ReadySnapshot | undefined {
    // Hydration may receive a projection before its raw dependencies.
    if (snapshot && sameStoreSnapshot(store.getState(), snapshot)) return serverSnapshot

    // A background update can add work while all previously displayed fields are still usable.
    if (lastReady && available && Reflect.ownKeys(available).length > 0 && equalFields(lastReady.data, available)) {
      return lastReady
    }
  }

  /** The route snapshot to present, reusing earlier ready data where possible while new work is pending. */
  function getSnapshot(): RouteSnapshot {
    const selection = observer.getSnapshot()

    switch (selection.status) {
      case 'ready': {
        const previous = lastReady ?? serverSnapshot
        const selected = selection.value.data

        lastReady = equalFields(previous.data, selected) ? previous : { status: 'ready', data: selected }
        return lastReady
      }
      case 'pending':
        lastReady = readyWhilePending(selection.available)
        return lastReady ?? selection
      case 'failed':
        lastReady = undefined
        return failedSnapshot
    }
  }

  return { subscribe: observer.subscribe, getSnapshot, getServerSnapshot: () => serverSnapshot }
}

export type RouteSelection = ReturnType<typeof createRouteSelection>
