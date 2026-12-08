import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

const notes = createSlice({
  name: 'notes',
  initialState: { revision: 0, broken: false },
  reducers: {
    revised(state) {
      state.revision++
    },
    broke(state) {
      state.broken = true
    },
  },
})

export const { revised, broke } = notes.actions

const createStore = defineStore({ reducer: { notes: notes.reducer } })

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
