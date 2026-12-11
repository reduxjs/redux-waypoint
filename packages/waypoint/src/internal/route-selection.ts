import type { Store } from '@reduxjs/toolkit'

import type { ParsedInputs } from '../modules/module-types'
import type { TrackedPromise } from '../modules/promise-reader'
import type { ModuleSelector, ReadRouteData, SelectionContext } from '../modules/selection-observer'
import type { RenderedData, RouteEntry, RouteView } from '../navigation/route-data'
import type { DocumentState, RouteState } from '../store'

import { createPromiseReader, observeRecord } from '../modules/promise-reader'
import { equalFields, SelectionObserver } from '../modules/selection-observer'
import { findMatchedRoute, routesAbove, serverOnlyRouteError } from '../routing/route-lookup'
import { withoutQuerySlices } from './query-cache'

export type { InputSchemas, ParsedInputs } from '../modules/module-types'
export type { ModuleSelector } from '../modules/selection-observer'

export {
  componentResultKey,
  documentFrameKey,
  parseComponentInputs,
  serializeComponentInputs,
} from '../modules/component-inputs'
export {
  componentHeader,
  componentPropsHeader,
  maxComponentHeaderLength,
  refreshComponentsHeader,
} from '../modules/component-protocol'

/** One promise for React to retry, shared by the renders waiting on these dependencies. */
type Retry = { promise: Promise<void>; resolve: () => void; dependencies: WeakSet<TrackedPromise> }

function createRetry(): Retry {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })

  return { promise, resolve, dependencies: new WeakSet() }
}

/**
 * Selections in one delivered tree share this reader. A route can suspend before React subscribes to it, so wake
 * those renders when a dependency settles or the store changes. A parent may now omit the suspended child.
 * Track pending reads weakly so they can be collected. Mounted routes subscribe to their own dependencies.
 */
export function createSelectionReader() {
  let retry: Retry | undefined

  function wake() {
    retry?.resolve()
    retry = undefined
  }

  const reader = createPromiseReader((dependency) => {
    if (retry?.dependencies.has(dependency)) wake()
  })

  /** Share a retry promise across suspended renders. Any one of their dependencies can resolve it. */
  function waitFor(dependencies: Iterable<TrackedPromise> = []) {
    retry ??= createRetry()
    for (const dependency of dependencies) retry.dependencies.add(dependency)

    return retry.promise
  }

  /** Wake suspended renders when Redux state changes. Unsubscribe when the delivery retires. */
  function observeStore(store: Store<unknown>) {
    let previous = store.getState()
    const unsubscribe = store.subscribe(() => {
      const state = store.getState()
      if (Object.is(previous, state)) return

      previous = state
      wake()
    })

    // A render can suspend before its delivery starts observing the store.
    wake()

    return () => {
      unsubscribe()
      wake()
    }
  }

  return { ...reader, waitFor, observeStore }
}

export type SelectionReader = ReturnType<typeof createSelectionReader>

type DataRecord = Record<string, unknown>
type ReadySnapshot = { status: 'ready'; data: DataRecord }
type PendingSnapshot = { status: 'pending'; dependencies: ReadonlySet<TrackedPromise> }
type RouteSnapshot = ReadySnapshot | PendingSnapshot | { status: 'failed'; retryable?: true }

const retryableSnapshot = { status: 'failed', retryable: true } as const
const failedSnapshot = { status: 'failed' } as const

function sameRoute(left: RouteState, right: RouteState) {
  return left.pathname === right.pathname && left.pattern === right.pattern
}

/**
 * Check whether the browser store still matches the server snapshot. `defineStore` rebuilds the Waypoint slice
 * from the URL, so compare its pathname and pattern. Other slices keep their decoded identity until a dispatch
 * or a streamed update changes them. The comparison leaves out RTK Query API slices, which never keep the server's
 * identity: the browser receives their entries one at a time, and RTK Query changes them for its own bookkeeping.
 */
function sameStoreSnapshot(current: DocumentState, server: DocumentState) {
  if (current === server) return true
  if (!sameRoute(current.waypoint, server.waypoint)) return false

  return equalFields(withoutQuerySlices({ ...current, waypoint: server.waypoint }), withoutQuerySlices(server))
}

type ReachedRoute<State extends DocumentState, Inputs extends ParsedInputs> = SelectionContext<State, Inputs> & {
  select: ModuleSelector<State, Inputs>
  loaderData: DataRecord
  /** The selected data used for the server render. */
  data: DataRecord
  /**
   * The Redux snapshot SSR used. While the browser store still matches, we can show the server data even if a
   * dependency is still pending.
   */
  snapshot: State | undefined
  /** The routes that enclose a route's view. A managed component's selector reads none. */
  routes?: readonly RouteEntry[] | undefined
}

/** Read the routes above a route's outermost occurrence, as its selector does on the server. */
function browserRouteLookup(routes: readonly RouteEntry[], file: string): ReadRouteData {
  const above = routesAbove(routes, file)

  return (pattern) => {
    const route = findMatchedRoute(above, pattern)
    if (!route.record) throw serverOnlyRouteError(pattern)

    return route.record
  }
}

/**
 * Describe a client route to the routes below it. A selector below can read this route's deferred fields, and as on
 * the server, a failure there is this route's loader's to retry.
 */
export function createRouteEntry(
  place: Pick<RouteEntry, 'kind' | 'pattern'>,
  file: string,
  inputs: ParsedInputs,
  loaderData: Record<string, unknown>,
  reader: SelectionReader,
): RouteEntry {
  observeRecord(loaderData, reader, file)

  return {
    kind: place.kind,
    pattern: place.pattern,
    file,
    record: { params: inputs.params, search: inputs.search, loaderData },
  }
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
  routes,
}: ReachedRoute<State, Inputs>) {
  const record = observeRecord(loaderData, reader, file)
  if (!record) throw new Error('Expected a decoded loader record.')

  const routeData = routes && browserRouteLookup(routes, file)
  const observer = new SelectionObserver(select, record, { file, store, reader, inputs, routeData })
  const serverSnapshot: ReadySnapshot = { status: 'ready', data }
  let lastReady: ReadySnapshot | undefined

  /** Decide whether the previous data still matches what this pending selection can show. */
  function readyWhilePending(availableData: DataRecord | undefined): ReadySnapshot | undefined {
    // Hydration may receive a projection before its raw dependencies.
    if (snapshot && sameStoreSnapshot(store.getState(), snapshot)) return serverSnapshot

    // A background update can add work while all previously displayed fields are still usable.
    if (
      lastReady &&
      availableData &&
      Reflect.ownKeys(availableData).length > 0 &&
      equalFields(lastReady.data, availableData)
    ) {
      return lastReady
    }
  }

  function getSnapshot(): RouteSnapshot {
    const selection = observer.getSnapshot()

    switch (selection.status) {
      case 'ready': {
        const previous = lastReady ?? serverSnapshot
        const selectedData = selection.fields.data

        lastReady = equalFields(previous.data, selectedData) ? previous : { status: 'ready', data: selectedData }
        return lastReady
      }
      case 'pending':
        lastReady = readyWhilePending(selection.availableData)
        return lastReady ?? selection
      case 'failed':
        lastReady = undefined
        return selection.producer === undefined ? failedSnapshot : retryableSnapshot
    }
  }

  return { subscribe: observer.subscribe, getSnapshot, getServerSnapshot: () => serverSnapshot }
}

export type RouteSelection = ReturnType<typeof createRouteSelection>

const noSubscription = () => () => {}

/** The view of a route without a selector. Its data stays the same for its delivery. */
export function fixedRouteView(rendered: RenderedData): RouteView {
  const getSnapshot = () => rendered
  return { subscribe: noSubscription, getSnapshot, getServerSnapshot: getSnapshot }
}

/**
 * What a selected route's view renders, for the components below it. A ready selection shows its data. While the
 * selection is pending, the view shows the fields it kept from the page's previous delivery, or else what it last
 * showed. During discovery the view renders the current selection, as the route does.
 */
export function selectedRouteView(
  selection: RouteSelection,
  loaderData: Record<string, unknown>,
  kept: () => RenderedData | undefined,
  discovering: boolean,
): RouteView {
  const server: RenderedData = { data: selection.getServerSnapshot().data, loaderData }
  let last = server

  function getSnapshot() {
    const snapshot = selection.getSnapshot()
    if (snapshot.status !== 'ready') return kept() ?? last

    if (snapshot.data !== last.data) last = { data: snapshot.data, loaderData }
    return last
  }

  return { subscribe: selection.subscribe, getSnapshot, getServerSnapshot: discovering ? getSnapshot : () => server }
}
