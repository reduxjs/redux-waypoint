import { defineStore } from '@reduxjs/waypoint'

type Action = { type: string }

const createStore = defineStore({
  reducer: {
    // The project shows its files only once the browser opens them. These tests never do.
    filesOpen: (state = false, action: Action) => state || action.type === 'openFiles',
  },
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
