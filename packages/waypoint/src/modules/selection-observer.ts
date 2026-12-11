import type { Store } from '@reduxjs/toolkit'

import type { ParsedInputs, SelectArgs } from './module-types'
import type { ObservedRecord, PromiseReader, RecordField } from './promise-reader'

import { observeRecord, TrackedPromise } from './promise-reader'

export type SelectionFields = { data: Record<string, unknown>; loaderData: Record<string, unknown> }

type ReadableStore<State> = Pick<Store<State>, 'getState' | 'subscribe'>

/** Selectors see a different record for each loader. The shared runtime uses a record of unknown fields here. */
type RuntimeSelectArgs<Inputs> = Inputs &
  Pick<SelectArgs<{ loader: () => Record<string, unknown> }>, 'loaderData' | 'read' | 'routeData'>

/** What a selector reads about a route above it. */
export type RouteRecord = ParsedInputs & { readonly loaderData: Record<string, unknown> }

/** Find a route above the selector's own by its pattern. */
export type ReadRouteData = (pattern: string) => RouteRecord

export type ModuleSelector<State, Inputs extends ParsedInputs = ParsedInputs> = (
  state: State,
  args: RuntimeSelectArgs<Inputs>,
) => unknown

export type SelectionContext<State, Inputs extends ParsedInputs = ParsedInputs> = {
  file: string
  store: ReadableStore<State>
  reader: PromiseReader
  inputs: Inputs
  /** Only a route's selector can read the routes above it. */
  routeData?: ReadRouteData | undefined
}

/** A managed component renders under whichever route shows it, so its selector has no routes above it to read. */
function componentRouteData(): never {
  throw new Error('A managed component’s selector can’t read route data. Read it with useRouteData in its view.')
}

/**
 * If a selector has returned a record, `availableData` has the fields that are already ready. If `read()` suspended
 * inside the selector, there's no record yet.
 */
export type SelectionResult =
  | { status: 'ready'; fields: SelectionFields }
  | { status: 'pending'; dependencies: Set<TrackedPromise>; availableData?: Record<string, unknown> }
  | { status: 'failed'; error: unknown; producer?: string }

/**
 * Run the selector against the current state. It can suspend inside `read()` or return a record with fields that
 * are still pending.
 */
function evaluateSelection(
  file: string,
  runSelector: () => unknown,
  reader: PromiseReader,
  loaderRecord: ObservedRecord,
  onReject: (error: unknown, dependency: TrackedPromise) => void,
): SelectionResult {
  let selected: unknown

  try {
    selected = runSelector()
  } catch (error) {
    if (error instanceof TrackedPromise) return { status: 'pending', dependencies: new Set([error]) }
    throw error
  }

  // A selector can return `loaderData` directly. Reuse the fields we've already read so getters don't run twice.
  const selectedRecord = selected === loaderRecord.raw ? loaderRecord : observeRecord(selected, reader)
  const isThenable = reader.track(selected) !== undefined

  if (isThenable || !selectedRecord) {
    throw new TypeError(`Selector for "${file}" must return a plain record synchronously.`)
  }

  const dependencies = new Set<TrackedPromise>()
  const fulfilledFields: RecordField[] = []

  for (const [key, field] of selectedRecord.fields) {
    try {
      fulfilledFields.push([key, field instanceof TrackedPromise ? field.read(onReject) : field])
    } catch (error) {
      if (!(error instanceof TrackedPromise)) throw error
      dependencies.add(error)
    }
  }

  const data = Object.fromEntries(fulfilledFields)

  if (dependencies.size) return { status: 'pending', dependencies, availableData: data }

  return { status: 'ready', fields: { data, loaderData: loaderRecord.raw } }
}

/** Selectors return new records freely. Only changes to their own fields change the projection. */
export function equalFields(left: Record<PropertyKey, unknown>, right: Record<PropertyKey, unknown>) {
  if (left === right) return true

  const keys = Reflect.ownKeys(left)

  return (
    keys.length === Reflect.ownKeys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]))
  )
}

/** Recheck a pending result as soon as any of its dependencies settles. */
function hasSettledDependency(result: SelectionResult) {
  return result.status === 'pending' && [...result.dependencies].some((dependency) => !dependency.pending)
}

function isSameProjection(previous: SelectionResult, next: SelectionResult) {
  return previous.status === 'ready' && next.status === 'ready' && equalFields(previous.fields.data, next.fields.data)
}

/**
 * Observe one selection of one loader record. Reading a snapshot never subscribes.
 * Each subscriber follows Redux and just the promises required by its current selection.
 * The server can stop at readiness, while a mounted view can keep following later changes.
 */
export class SelectionObserver<State, Inputs extends ParsedInputs> {
  private snapshot?: SelectionResult
  private selectedState?: State
  private rejected: { error: unknown; dependency: TrackedPromise } | undefined
  private readonly onReject = (error: unknown, dependency: TrackedPromise) => {
    this.rejected = { error, dependency }
  }
  private readonly args: RuntimeSelectArgs<Inputs>

  constructor(
    private readonly select: ModuleSelector<State, Inputs>,
    private readonly record: ObservedRecord,
    private readonly context: SelectionContext<State, Inputs>,
  ) {
    this.args = {
      ...context.inputs,
      loaderData: record.raw,
      read: (value) => context.reader.read(value, this.onReject),
      // The selector names the route's module type. The runtime finds the route by its pattern and returns its record.
      routeData: (context.routeData ?? componentRouteData) as RuntimeSelectArgs<Inputs>['routeData'],
    }
  }

  /** Reuse the previous result until the store changes or a pending dependency settles. */
  getSnapshot = (): SelectionResult => {
    const { file, store, reader } = this.context
    const state = store.getState()
    const previous = this.snapshot

    if (previous && Object.is(this.selectedState, state) && !hasSettledDependency(previous)) return previous

    this.selectedState = state

    this.rejected = undefined
    try {
      const next = evaluateSelection(file, () => this.select(state, this.args), reader, this.record, this.onReject)

      // Returning the same snapshot lets React skip a render when the selected fields haven't changed.
      if (previous && isSameProjection(previous, next)) return previous

      this.snapshot = next
    } catch (error) {
      this.snapshot = this.failed(error)
    }

    return this.snapshot
  }

  /** Attribute a selector failure only when the rejected read escaped this evaluation. */
  private failed(error: unknown): SelectionResult {
    const rejected = this.rejected
    const producer = rejected && Object.is(rejected.error, error) ? rejected.dependency.producer : undefined
    return producer === undefined ? { status: 'failed', error } : { status: 'failed', error, producer }
  }

  /**
   * Listen for a change in state or a dependency. Notify the subscriber only if the selection changes, and
   * return a way to unsubscribe.
   */
  subscribe = (notify: (snapshot: SelectionResult) => void) => {
    const getSnapshot = this.getSnapshot
    let subscribed = true
    let current = getSnapshot()
    let unwatchDependencies = watchDependencies(current)
    const unsubscribeStore = this.context.store.subscribe(update)

    /** Listen to the promises this result is waiting on. Remove those listeners when its dependencies change. */
    function watchDependencies(result: SelectionResult) {
      if (result.status !== 'pending') return () => {}

      const listeners = [...result.dependencies].map((dependency) => dependency.subscribe(update))

      return () => {
        for (const remove of listeners) remove()
      }
    }

    function update() {
      // Redux takes a copy of its listeners before notifying. Another listener in
      // that dispatch may already have disposed this observation.
      if (!subscribed) return

      const next = getSnapshot()
      if (Object.is(current, next)) return

      unwatchDependencies()
      current = next
      unwatchDependencies = watchDependencies(next)
      notify(next)
    }

    return () => {
      subscribed = false
      unsubscribeStore()
      unwatchDependencies()
    }
  }
}
