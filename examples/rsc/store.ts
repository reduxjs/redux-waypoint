import type { PayloadAction } from '@reduxjs/toolkit'

import type { ServiceExtra } from './projects-api'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

import { projectsApi } from './projects-api'
import { serviceOrigin, serviceToken } from './session'

export type Update = { baseRevision: number; title: string; description: string }

const project = createSlice({
  name: 'project',
  initialState: { title: '', revision: 0, notesLoaded: 0, showNoteIds: false },
  reducers: {
    noteLoaded(state) {
      state.notesLoaded++
    },
    toggleNoteIds(state) {
      state.showNoteIds = !state.showNoteIds
    },
    rename(state, { payload }: PayloadAction<string>) {
      state.title = payload
      state.revision++
    },
    applyUpdate(state, { payload }: PayloadAction<Update>) {
      if (state.revision !== payload.baseRevision) return
      state.title = payload.title
      state.revision++
    },
  },
})

export const { rename, applyUpdate, noteLoaded, toggleNoteIds } = project.actions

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
    project: project.reducer,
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
