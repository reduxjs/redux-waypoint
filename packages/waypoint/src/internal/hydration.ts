import type { Reducer } from '@reduxjs/toolkit'

import type { DocumentState, RouteState } from '../store'

import { createAction, nanoid } from '@reduxjs/toolkit'

export type { DocumentState, DocumentStore } from '../store'

type Slices = Record<string, unknown>

/**
 * Collect the application slices that changed between two server states. Slices are compared by
 * identity, so assigning the same value conveys no write intent.
 */
export function changedSlices(previous: Slices, state: Slices): Slices {
  return Object.fromEntries(
    Object.entries(state).filter(([key, value]) => key !== 'waypoint' && !Object.is(previous[key], value)),
  )
}

/**
 * Open a delivery for a route and apply its initial server changes. The action creator allocates
 * the ID, rather than the reducer, so a serialized action replays with the same ID.
 */
export const startDelivery = createAction(
  '@@waypoint/delivery/start',
  (route: RouteState, changes: Slices, id = nanoid()) => ({
    payload: { route, changes },
    meta: id,
  }),
)

/** Apply streamed server values while their delivery is open, skipping slices the client has edited. */
export const restoreSlices = createAction('@@waypoint/delivery/restore', (id: string, changes: Slices) => ({
  payload: changes,
  meta: id,
}))

export const finishDelivery = createAction<string>('@@waypoint/delivery/finish')

/** Copy server values into existing application slices. Returns the same state when nothing changes. */
function applySlices<State extends Slices>(state: State, changes: Slices, edited: readonly string[] = []) {
  const updates = Object.entries(changes).filter(([key, value]) => {
    const isApplicationSlice = key !== 'waypoint' && Object.hasOwn(state, key)
    return isApplicationSlice && !edited.includes(key) && !Object.is(state[key], value)
  })

  return updates.length ? { ...state, ...Object.fromEntries(updates) } : state
}

/**
 * While a delivery is open, mark the application slices an ordinary action changed as edited by the
 * client. Recording the edit in the same reduction also covers middleware dispatches, and a slice
 * stays edited even when a later action restores its earlier value.
 */
function recordEdits<State extends DocumentState & Slices>(previous: State, next: State): State {
  const { delivery } = previous.waypoint
  if (!delivery || next === previous) return next

  const newlyEdited = Object.keys(next).filter(
    (key) => key !== 'waypoint' && !Object.is(next[key], previous[key]) && !delivery.edited.includes(key),
  )
  if (!newlyEdited.length) return next

  return {
    ...next,
    waypoint: { ...next.waypoint, delivery: { ...delivery, edited: [...delivery.edited, ...newlyEdited] } },
  }
}

/**
 * Let server deliveries and client edits share application slices. An open delivery lives in the
 * reserved route slice, so its ownership serializes with the rest of the state. Restored server
 * values never replace a slice the client edited during that delivery.
 */
export function withDocumentHydration<State extends DocumentState & Slices>(reduce: Reducer<State>): Reducer<State> {
  return (state, action) => {
    if (!state) return reduce(state, action)

    const { delivery } = state.waypoint

    if (startDelivery.match(action)) {
      const { route, changes } = action.payload
      return { ...applySlices(state, changes), waypoint: { ...route, delivery: { id: action.meta, edited: [] } } }
    }

    if (restoreSlices.match(action)) {
      return delivery?.id === action.meta ? applySlices(state, action.payload, delivery.edited) : state
    }

    if (finishDelivery.match(action)) {
      if (delivery?.id !== action.payload) return state

      const { pathname, pattern } = state.waypoint
      return { ...state, waypoint: { pathname, pattern } }
    }

    return recordEdits(state, reduce(state, action))
  }
}
