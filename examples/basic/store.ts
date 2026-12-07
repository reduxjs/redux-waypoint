import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

/** A display preference. The server never sees it: it lives in the browser's Redux store. */
const preferences = createSlice({
  name: 'preferences',
  initialState: { hideCompleted: false },
  reducers: {
    toggleHideCompleted(state) {
      state.hideCompleted = !state.hideCompleted
    },
  },
})

export const { toggleHideCompleted } = preferences.actions

const createStore = defineStore({ reducer: { preferences: preferences.reducer } })

export default createStore

export type AppState = ReturnType<ReturnType<typeof createStore>['getState']>
