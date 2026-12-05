import type { Reducer } from '@reduxjs/toolkit'

import type { DocumentState, RouteState } from '../store'

import { createAction, nanoid } from '@reduxjs/toolkit'

export type { DocumentState, DocumentStore } from '../store'

type Slices = Record<string, unknown>

/** Redux changes sent from the server. `slices` has the new values of application slices that changed. */
export type StateChanges = { slices: Slices }

/** Compare application slices by identity. If a loader assigns the existing value, there's no change to send. */
function changedSlices(previous: Slices, state: Slices): Slices {
  return Object.fromEntries(
    Object.entries(state).filter(([key, value]) => key !== 'waypoint' && !Object.is(previous[key], value)),
  )
}

export function stateChanges(previous: Slices, state: Slices): StateChanges {
  return { slices: changedSlices(previous, state) }
}

/** Read previously delivered slices from this request, including values equal to their reducer defaults. */
function pickServerSlices(state: Slices, keys: readonly string[] = []): Slices {
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(state, key)).map((key) => [key, state[key]]))
}

/**
 * Start this route's delivery with the first set of changes. Generate the ID when creating the action so
 * replaying it uses the original ID.
 */
export const startDelivery = createAction(
  '@@waypoint/delivery/start',
  (route: RouteState, changes: StateChanges, id = nanoid(), restoredSlices?: readonly string[]) => ({
    payload: { route, changes, restoredSlices },
    meta: id,
  }),
)

/** Start a new response for the same page, preserving every slice edited since the page arrived. */
export const refreshDelivery = createAction(
  '@@waypoint/delivery/refresh',
  (changes: StateChanges, checkpoint: Slices) => ({
    payload: { changes, checkpoint },
    meta: nanoid(),
  }),
)

/** Apply updates from the current delivery only to slices the client hasn't edited. */
export const restoreSlices = createAction('@@waypoint/delivery/restore', (id: string, changes: StateChanges) => ({
  payload: changes,
  meta: id,
}))

export const finishDelivery = createAction<string>('@@waypoint/delivery/finish')

/** Remember delivered slices even when their values match the browser, so a future refresh can reset them. */
function applySlices<State extends DocumentState & Slices>(state: State, changes: Slices): State {
  const { serverSlices = [], localEdits = [] } = state.waypoint
  const delivered = Object.entries(changes).filter(
    ([key]) => key !== 'waypoint' && Object.hasOwn(state, key) && !localEdits.includes(key),
  )
  const updates = delivered.filter(([key, value]) => !Object.is(state[key], value))
  const added = delivered.map(([key]) => key).filter((key) => !serverSlices.includes(key))

  if (!updates.length && !added.length) return state

  const waypoint = added.length ? { ...state.waypoint, serverSlices: [...serverSlices, ...added] } : state.waypoint
  return { ...state, ...Object.fromEntries(updates), waypoint }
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
      const { route, changes, restoredSlices } = action.payload
      const waypoint = {
        pathname: route.pathname,
        pattern: route.pattern,
        delivery: { id: action.meta },
        localEdits: [],
        ...(restoredSlices?.length && { serverSlices: restoredSlices }),
      }
      return applySlices({ ...state, waypoint }, changes.slices)
    }

    if (refreshDelivery.match(action)) {
      const waypoint = { ...state.waypoint, delivery: { id: action.meta }, localEdits: localEdits ?? [] }
      const { changes, checkpoint } = action.payload
      const previouslyOwned = pickServerSlices(checkpoint, waypoint.serverSlices)
      return applySlices({ ...state, waypoint }, { ...previouslyOwned, ...changes.slices })
    }

    if (restoreSlices.match(action)) {
      return delivery?.id === action.meta ? applySlices(state, action.payload.slices) : state
    }

    if (finishDelivery.match(action)) {
      if (delivery?.id !== action.payload) return state

      const { delivery: _finished, ...waypoint } = state.waypoint
      return { ...state, waypoint }
    }

    return recordEdits(state, reduce(state, action))
  }
}
