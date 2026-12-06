import type { PayloadAction } from '@reduxjs/toolkit'

import type { ServiceExtra } from './projects-api'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

import { projectsApi } from './projects-api'
import { serviceToken } from './session'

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

/**
 * Project details by project ID. The edit page's loader adds the detail it read, and the page adds a detail it saved,
 * since a save doesn't refresh the page.
 */
const projectDetails = createSlice({
  name: 'projectDetails',
  initialState: {} as Record<string, string>,
  reducers: {
    detailChanged(state, { payload }: PayloadAction<{ id: string; detail: string }>) {
      state[payload.id] = payload.detail
    },
  },
})

export const { detailChanged } = projectDetails.actions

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
    projectDetails: projectDetails.reducer,
    service: service.reducer,
    [projectsApi.reducerPath]: projectsApi.reducer,
  },
  middleware(getDefaultMiddleware, context) {
    // Only server request stores receive the request context. Browser queries send no credential.
    const extraArgument: ServiceExtra = { serviceToken: context?.get(serviceToken) ?? null }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(projectsApi.middleware)
  },
  apis: [projectsApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
