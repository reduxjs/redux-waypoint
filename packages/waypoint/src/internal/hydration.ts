import type { Reducer, Store } from '@reduxjs/toolkit'

import { createAction } from '@reduxjs/toolkit'

type Slices = Record<string, unknown>

const trackLocalEdits = createAction<boolean>('@@waypoint/document/tracking')
const restoreSlices = createAction<Slices>('@@waypoint/document/restore')

/**
 * Each restored store tracks edits only while its initial document is streaming.
 * Check at the reducer so an action dispatched by middleware before a frame reaches
 * the store can still claim its slice. Reverting a local edit also keeps that claim.
 */
export function withDocumentHydration<State extends Slices>(reducer: Reducer<State>): Reducer<State> {
  let editedSlices: Set<string> | undefined

  return (state, action) => {
    if (trackLocalEdits.match(action) && state) {
      editedSlices = action.payload ? new Set() : undefined
      return state
    }

    const local = editedSlices
    if (restoreSlices.match(action) && local && state) {
      const updates = Object.entries(action.payload).filter(
        ([key, value]) =>
          key !== 'waypoint' && Object.hasOwn(state, key) && !local.has(key) && !Object.is(state[key], value),
      )
      return updates.length ? { ...state, ...Object.fromEntries(updates) } : state
    }

    const next = reducer(state, action)
    if (local && state && next !== state) {
      for (const key of Object.keys(next)) {
        if (!Object.is(state[key], next[key])) local.add(key)
      }
    }

    return next
  }
}

/** Apply the initial document's updates to the store its components already subscribe to. */
export async function receiveDocumentUpdates(store: Store<unknown>, updates: AsyncIterable<Slices>) {
  try {
    store.dispatch(trackLocalEdits(true))
    for await (const slices of updates) store.dispatch(restoreSlices(slices))
  } finally {
    store.dispatch(trackLocalEdits(false))
  }
}
