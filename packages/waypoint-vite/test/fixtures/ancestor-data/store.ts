import { defineStore } from '@reduxjs/waypoint'

type Action = { type: string }

const createStore = defineStore({
  reducer: {
    edits: (state = 0, action: Action) => (action.type === 'edit' ? state + 1 : state),
    following: (state = false, action: Action) => state || action.type === 'follow',
    readingDetail: (state = false, action: Action) => state || action.type === 'readDetail',
  },
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
