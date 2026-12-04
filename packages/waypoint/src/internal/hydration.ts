import type { Reducer } from '@reduxjs/toolkit'

import type { DocumentState, RouteState } from '../store'

import { createAction, nanoid } from '@reduxjs/toolkit'

export type { DocumentState, DocumentStore } from '../store'

type Slices = Record<string, unknown>

/** Compare application slices by identity. If a loader assigns the existing value, there's no change to send. */
export function changedSlices(previous: Slices, state: Slices): Slices {
  return Object.fromEntries(
    Object.entries(state).filter(([key, value]) => key !== 'waypoint' && !Object.is(previous[key], value)),
  )
}

/**
 * Start this route's delivery with the first set of changes. Generate the ID when creating the action so
 * replaying it uses the original ID.
 */
export const startDelivery = createAction(
  '@@waypoint/delivery/start',
  (route: RouteState, changes: Slices, id = nanoid()) => ({
    payload: { route, changes },
    meta: id,
  }),
)

/** Start a new response for the same page, preserving every slice edited since the page arrived. */
export const refreshDelivery = createAction('@@waypoint/delivery/refresh', (changes: Slices) => ({
  payload: changes,
  meta: nanoid(),
}))

/** Apply updates from the current delivery only to slices the client hasn't edited. */
export const restoreSlices = createAction('@@waypoint/delivery/restore', (id: string, changes: Slices) => ({
  payload: changes,
  meta: id,
}))

export const finishDelivery = createAction<string>('@@waypoint/delivery/finish')

/** Keep the existing state object if there are no applicable changes from the server. */
function applySlices<State extends Slices>(state: State, changes: Slices, edited: readonly string[] = []) {
  const updates = Object.entries(changes).filter(([key, value]) => {
    const isApplicationSlice = key !== 'waypoint' && Object.hasOwn(state, key)
    return isApplicationSlice && !edited.includes(key) && !Object.is(state[key], value)
  })

  return updates.length ? { ...state, ...Object.fromEntries(updates) } : state
}

/**
 * Mark a slice as edited in the same reducer call that changes it, including actions dispatched by middleware. A
 * later edit back to the original value still counts as a client edit.
 */
function recordEdits<State extends DocumentState & Slices>(previous: State, next: State): State {
  const { localEdits } = previous.waypoint
  if (!localEdits || next === previous) return next

  const newlyEdited = Object.keys(next).filter(
    (key) => key !== 'waypoint' && !Object.is(next[key], previous[key]) && !localEdits.includes(key),
  )
  if (!newlyEdited.length) return next

  return {
    ...next,
    waypoint: { ...next.waypoint, localEdits: [...localEdits, ...newlyEdited] },
  }
}

/**
 * Keep the active delivery ID and the page's edited slice names in Redux state so action replay
 * reconstructs both. Only document restoration or a navigation starts a new page.
 */
export function withDocumentHydration<State extends DocumentState & Slices>(reduce: Reducer<State>): Reducer<State> {
  return (state, action) => {
    if (!state) return reduce(state, action)

    const { delivery, localEdits } = state.waypoint

    if (startDelivery.match(action)) {
      const { route, changes } = action.payload
      return { ...applySlices(state, changes), waypoint: { ...route, delivery: { id: action.meta }, localEdits: [] } }
    }

    if (refreshDelivery.match(action)) {
      return {
        ...applySlices(state, action.payload, localEdits),
        waypoint: { ...state.waypoint, delivery: { id: action.meta }, localEdits: localEdits ?? [] },
      }
    }

    if (restoreSlices.match(action)) {
      return delivery?.id === action.meta ? applySlices(state, action.payload, localEdits) : state
    }

    if (finishDelivery.match(action)) {
      if (delivery?.id !== action.payload) return state

      const { pathname, pattern } = state.waypoint
      return { ...state, waypoint: { pathname, pattern, localEdits: localEdits ?? [] } }
    }

    return recordEdits(state, reduce(state, action))
  }
}
