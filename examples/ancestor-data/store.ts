import type { PayloadAction } from '@reduxjs/toolkit'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

/** The projects the visitor starred. The server never sees them: they live in the browser's Redux store. */
const starred = createSlice({
  name: 'starred',
  initialState: [] as string[],
  reducers: {
    toggleStar(state, { payload: projectId }: PayloadAction<string>) {
      return state.includes(projectId) ? state.filter((id) => id !== projectId) : [...state, projectId]
    },
  },
})

export const { toggleStar } = starred.actions

const createStore = defineStore({ reducer: { starred: starred.reducer } })

export default createStore

export type AppState = ReturnType<ReturnType<typeof createStore>['getState']>
