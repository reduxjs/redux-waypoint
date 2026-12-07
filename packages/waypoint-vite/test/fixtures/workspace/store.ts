import type { PayloadAction } from '@reduxjs/toolkit'

import type { ServiceExtra } from './projects-api'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

import { projectsApi } from './projects-api'
import { serviceOrigin, serviceToken } from './session'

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
    [projectsApi.reducerPath]: projectsApi.reducer,
  },
  middleware(getDefaultMiddleware, context) {
    // Only server request stores receive the request context. Browser queries send no credential, and read the service
    // origin that the root loader put in state.
    const extraArgument: ServiceExtra = {
      serviceToken: context?.get(serviceToken) ?? null,
      serviceOrigin: context?.get(serviceOrigin) ?? null,
    }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(projectsApi.middleware)
  },
  apis: [projectsApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
