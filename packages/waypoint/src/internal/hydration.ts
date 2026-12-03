import type { Reducer } from '@reduxjs/toolkit'

import type { DocumentState, DocumentStore, RouteState } from '../store'

import { createAction, nanoid } from '@reduxjs/toolkit'

export type { DocumentState, DocumentStore } from '../store'

type Slices = Record<string, unknown>

/** Compare successive server values by slice identity. Assigning the same value conveys no write intent. */
export function changedSlices(previous: Slices, state: Slices): Slices {
  return Object.fromEntries(
    Object.entries(state).filter(([key, value]) => key !== 'waypoint' && !Object.is(previous[key], value)),
  )
}

/** Allocate ownership when creating the action so serialized actions replay with the same ID. */
export const startDelivery = createAction(
  '@@waypoint/delivery/start',
  (route: RouteState, changes: Slices, id = nanoid()) => ({
    payload: { route, changes },
    meta: id,
  }),
)

export const restoreSlices = createAction('@@waypoint/delivery/restore', (id: string, changes: Slices) => ({
  payload: changes,
  meta: id,
}))

export const finishDelivery = createAction<string>('@@waypoint/delivery/finish')

function applySlices<State extends Slices>(state: State, changes: Slices, edited: readonly string[] = []) {
  const updates = Object.entries(changes).filter(
    ([key, value]) =>
      key !== 'waypoint' && Object.hasOwn(state, key) && !edited.includes(key) && !Object.is(state[key], value),
  )
  return updates.length ? { ...state, ...Object.fromEntries(updates) } : state
}

/** Ownership lives in the reserved route slice for the duration of a delivery. Recording the
 * first edit in the same reduction also covers middleware dispatches and edits later undone.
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

    const next = reduce(state, action)
    if (!delivery || next === state) return next

    const edits = Object.keys(next).filter(
      (key) => key !== 'waypoint' && !Object.is(next[key], state[key]) && !delivery.edited.includes(key),
    )
    if (!edits.length) return next

    return {
      ...next,
      waypoint: { ...next.waypoint, delivery: { ...delivery, edited: [...delivery.edited, ...edits] } },
    }
  }
}

export async function receiveStateUpdates(
  store: DocumentStore,
  updates: AsyncIterable<Slices>,
  id: string,
  signal?: { readonly aborted: boolean },
) {
  const ownsUpdates = () => !signal?.aborted && store.getState().waypoint.delivery?.id === id
  if (!ownsUpdates()) return

  try {
    for await (const slices of updates) {
      if (!ownsUpdates()) break
      store.dispatch(restoreSlices(id, slices))
    }
  } catch (error) {
    if (ownsUpdates()) throw error
  } finally {
    if (store.getState().waypoint.delivery?.id === id) store.dispatch(finishDelivery(id))
  }
}
