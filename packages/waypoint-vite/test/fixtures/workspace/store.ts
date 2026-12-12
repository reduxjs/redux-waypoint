import type { PayloadAction } from '@reduxjs/toolkit'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

import { projectsApi } from './projects-api'

/** How many notes the server loaded for the page, and whether the browser shows each note's project. */
const notes = createSlice({
  name: 'notes',
  initialState: { loaded: 0, showProjectIds: false },
  reducers: {
    noteLoaded(state) {
      state.loaded++
    },
    toggleProjectIds(state) {
      state.showProjectIds = !state.showProjectIds
    },
  },
})

export const { noteLoaded, toggleProjectIds } = notes.actions

const service = createSlice({
  name: 'service',
  initialState: { origin: '' },
  reducers: {
    serviceConfigured(state, { payload }: PayloadAction<string>) {
      state.origin = payload
    },
  },
})

export const { serviceConfigured } = service.actions

const createStore = defineStore({
  reducer: {
    notes: notes.reducer,
    service: service.reducer,
  },
  apis: [projectsApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
