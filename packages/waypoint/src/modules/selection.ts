import type { Store } from '@reduxjs/toolkit'

import type { ParsedInputs, SelectArgs } from './module-types'
import type { ObservedRecord, PromiseReader, RecordField } from './promise-reader'

import { observeRecord, TrackedPromise } from './promise-reader'

export type ModuleData = { data: Record<string, unknown>; loaderData: Record<string, unknown> }
type ReadableStore<State> = Pick<Store<State>, 'getState' | 'subscribe'>
type SelectorContext<Inputs> = Inputs &
  Pick<SelectArgs<{ loader: () => Record<string, unknown> }>, 'loaderData' | 'read'>
export type ModuleSelector<State, Inputs extends ParsedInputs = ParsedInputs> = (
  state: State,
  context: SelectorContext<Inputs>,
) => unknown
export type SelectionContext<State, Inputs extends ParsedInputs = ParsedInputs> = {
  file: string
  store: ReadableStore<State>
  reader: PromiseReader
  inputs: Inputs
}

/** When the selector returns a record, available holds the fields already fulfilled.
 * A read that suspends inside the selector has no returned fields to compare yet.
 */
export type SelectionResult =
  | { status: 'ready'; value: ModuleData }
  | { status: 'pending'; dependencies: Set<TrackedPromise>; available?: Record<string, unknown> }
  | { status: 'failed'; error: unknown }

/** Both read() and returning a top-level thenable can introduce a dependency. */
function evaluateSelection(
  file: string,
  select: () => unknown,
  reader: PromiseReader,
  loader: ObservedRecord,
): SelectionResult {
  let selected: unknown

  try {
    selected = select()
  } catch (error) {
    if (error instanceof TrackedPromise) return { status: 'pending', dependencies: new Set([error]) }
    throw error
  }

  const record = selected === loader.raw ? loader : observeRecord(selected, reader)

  if (reader.track(selected) || !record) {
    throw new TypeError(`Selector for "${file}" must return a plain record synchronously.`)
  }

  const pending = new Set<TrackedPromise>()
  const ready: RecordField[] = []

  for (const [key, field] of record.fields) {
    try {
      ready.push([key, field instanceof TrackedPromise ? field.read() : field])
    } catch (error) {
      if (!(error instanceof TrackedPromise)) throw error
      pending.add(error)
    }
  }

  if (pending.size) return { status: 'pending', dependencies: pending, available: Object.fromEntries(ready) }

  return { status: 'ready', value: { data: Object.fromEntries(ready), loaderData: loader.raw } }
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

/**
 * Observe one selection of one loader record. Reading a snapshot never subscribes.
 * Each subscriber follows Redux and just the promises required by its current selection.
 * The server can stop at readiness, while a mounted view can keep following later changes.
 */
export class SelectionObserver<State, Inputs extends ParsedInputs> {
  private snapshot?: SelectionResult
  private state?: State
  private readonly args: SelectorContext<Inputs>

  constructor(
    private readonly select: ModuleSelector<State, Inputs>,
    private readonly record: ObservedRecord,
    private readonly context: SelectionContext<State, Inputs>,
  ) {
    this.args = { ...context.inputs, loaderData: record.raw, read: context.reader.read }
  }

  getSnapshot = (): SelectionResult => {
    const { file, store, reader } = this.context
    const state = store.getState()
    const previous = this.snapshot

    if (previous && Object.is(this.state, state)) {
      if (previous.status !== 'pending' || [...previous.dependencies].every((dependency) => dependency.pending)) {
        return previous
      }
    }

    this.state = state

    try {
      const next = evaluateSelection(file, () => this.select(state, this.args), reader, this.record)

      if (
        previous?.status === 'ready' &&
        next.status === 'ready' &&
        equalFields(previous.value.data, next.value.data)
      ) {
        return previous
      }

      this.snapshot = next
    } catch (error) {
      this.snapshot = { status: 'failed', error }
    }

    return this.snapshot
  }

  subscribe = (notify: (snapshot: SelectionResult) => void) => {
    const read = this.getSnapshot
    let active = true
    let current = read()
    let detach = watch(current)
    const unsubscribe = this.context.store.subscribe(check)

    function watch(result: SelectionResult) {
      return result.status === 'pending'
        ? [...result.dependencies].map((dependency) => dependency.subscribe(check))
        : []
    }

    function check() {
      // Redux takes a copy of its listeners before notifying. Another listener in
      // that dispatch may already have disposed this observation.
      if (!active) return
      const next = read()
      if (Object.is(current, next)) return

      for (const remove of detach) remove()
      current = next
      detach = watch(next)
      notify(next)
    }

    return () => {
      active = false
      unsubscribe()
      for (const remove of detach) remove()
    }
  }
}
