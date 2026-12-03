import type { Reducer } from '@reduxjs/toolkit'

import type { DocumentStore, RouteState } from '../store'

import { createAction } from '@reduxjs/toolkit'

export type { DocumentState, DocumentStore } from '../store'

type Slices = Record<string, unknown>

/** Compare successive server values by slice identity. Assigning the same value conveys no write intent. */
export function changedSlices(previous: Slices, state: Slices): Slices {
  return Object.fromEntries(
    Object.entries(state).filter(([key, value]) => key !== 'waypoint' && !Object.is(previous[key], value)),
  )
}

export const commitNavigation = createAction<{ route: RouteState; changes: Slices }>('@@waypoint/navigation/commit')

function applySlices<State extends Slices>(state: State, changes: Slices, local?: Set<string>) {
  const updates = Object.entries(changes).filter(
    ([key, value]) =>
      key !== 'waypoint' && Object.hasOwn(state, key) && !local?.has(key) && !Object.is(state[key], value),
  )
  return updates.length ? { ...state, ...Object.fromEntries(updates) } : state
}

const trackLocalEdits = createAction('@@waypoint/document/tracking', (tracking: boolean, route: RouteState) => ({
  payload: tracking,
  meta: route,
}))

const restoreSlices = createAction('@@waypoint/document/restore', (slices: Slices, route: RouteState) => ({
  payload: slices,
  meta: route,
}))

/**
 * Each restored store tracks edits to slices while its committed delivery is streaming.
 * Check at the reducer so an action dispatched by middleware before a frame reaches
 * the store can still claim its slice. Reverting a local edit also keeps that claim.
 */
export function withDocumentHydration<State extends Slices>(reducer: Reducer<State>): Reducer<State> {
  let editedSlices: Set<string> | undefined

  return (state, action) => {
    if (trackLocalEdits.match(action) && state) {
      if (state.waypoint === action.meta) editedSlices = action.payload ? (editedSlices ?? new Set()) : undefined
      return state
    }

    if (commitNavigation.match(action) && state) {
      // Start ownership in this dispatch: a layout effect can edit a slice before
      // the consumer reads even the first update from the new stream.
      editedSlices = new Set()
      return { ...applySlices(state, action.payload.changes), waypoint: action.payload.route }
    }

    const local = editedSlices
    if (restoreSlices.match(action) && state) {
      return local && state.waypoint === action.meta ? applySlices(state, action.payload, local) : state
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

/** A commit installs a fresh route object even for the same URL. Carry that delivery
 * identity into the reducer so a queued frame cannot cross a commit inside middleware.
 */
export async function receiveStateUpdates(
  store: DocumentStore,
  updates: AsyncIterable<Slices>,
  navigation?: { route: RouteState; signal: { readonly aborted: boolean } },
) {
  const route = navigation?.route ?? store.getState().waypoint
  const ownsUpdates = () => !navigation?.signal.aborted && store.getState().waypoint === route

  if (!ownsUpdates()) return

  try {
    if (!navigation) store.dispatch(trackLocalEdits(true, route))

    for await (const slices of updates) {
      if (!ownsUpdates()) break
      store.dispatch(restoreSlices(slices, route))
    }
  } catch (error) {
    if (ownsUpdates()) throw error
  } finally {
    if (store.getState().waypoint === route) store.dispatch(trackLocalEdits(false, route))
  }
}
