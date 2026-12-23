import type { PayloadAction } from '@reduxjs/toolkit'

import type { Cursor, Emoji, Position } from '../../../shared/cursors'
import type { AppState } from '../../store'

import { createSelector, createSlice, lruMemoize } from '@reduxjs/toolkit'
import { shallowEqual } from 'react-redux'

type Visitor = Omit<Cursor, 'active'> & { movedAt: number | null }

type CursorState = {
  status: 'off' | 'connecting' | 'connected' | 'reconnecting'
  id: string | null
  byId: Record<string, Visitor>
}

const initialState: CursorState = { status: 'off', id: null, byId: {} }

/** Use the receiving browser's clock so a difference in system time can't hide a live cursor. */
function visitor({ active, ...cursor }: Cursor, receivedAt: number): Visitor {
  return { ...cursor, movedAt: active ? receivedAt : null }
}

export const cursors = createSlice({
  name: 'cursors',
  initialState,
  reducers: {
    connecting(_, { payload }: PayloadAction<'connecting' | 'reconnecting'>) {
      return { ...initialState, status: payload }
    },
    disconnected() {
      return initialState
    },
    joinedRoom(_, { payload }: PayloadAction<{ id: string; cursors: Cursor[]; receivedAt: number }>) {
      const byId: Record<string, Visitor> = {}
      for (const cursor of payload.cursors) byId[cursor.id] = visitor(cursor, payload.receivedAt)

      return { status: 'connected', id: payload.id, byId }
    },
    visitorJoined(state, { payload }: PayloadAction<{ cursor: Cursor; receivedAt: number }>) {
      state.byId[payload.cursor.id] = visitor(payload.cursor, payload.receivedAt)
    },
    visitorLeft(state, { payload }: PayloadAction<string>) {
      delete state.byId[payload]
    },
    emojiChanged(state, { payload }: PayloadAction<{ id: string; emoji: Emoji }>) {
      const cursor = state.byId[payload.id]
      if (cursor) cursor.emoji = payload.emoji
    },
    positionsReceived(state, { payload }: PayloadAction<{ positions: Position[]; receivedAt: number }>) {
      for (const { id, x, y } of payload.positions) {
        const cursor = state.byId[id]
        if (!cursor) continue

        cursor.x = x
        cursor.y = y
        cursor.movedAt = payload.receivedAt
      }
    },
  },
})

const selectCursors = (state: AppState) => state.cursors
const stableIds = { memoize: lruMemoize, memoizeOptions: { resultEqualityCheck: shallowEqual } }
const pointerLimit = 12

/** Keep the local row first, then use join order. Movement should only rerender the rows that changed. */
export const selectDemoIds = createSelector(
  selectCursors,
  ({ byId, id }) => {
    if (!id) return []
    const others = Object.keys(byId).filter((key) => key !== id)
    return [id, ...others.slice(0, 4)]
  },
  stableIds,
)

/** Prefer recent movers in a busy room, keeping a stable rendering order between batches. */
export const selectRemoteIds = createSelector(
  selectCursors,
  ({ byId, id }) => {
    const visitors = Object.values(byId).filter((cursor) => cursor.id !== id && cursor.movedAt !== null)
    if (visitors.length > pointerLimit) visitors.sort((a, b) => b.movedAt! - a.movedAt!)

    return visitors
      .slice(0, pointerLimit)
      .map((cursor) => cursor.id)
      .sort()
  },
  stableIds,
)
