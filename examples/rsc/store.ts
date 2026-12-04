import type { PayloadAction } from '@reduxjs/toolkit'

import { createSlice } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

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

const createStore = defineStore({ reducer: { project: project.reducer } })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
