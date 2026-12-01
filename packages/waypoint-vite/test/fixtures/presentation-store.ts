import { defineStore } from '@reduxjs/waypoint'

const createStore = defineStore({
  reducer: { revision: (state = 0, action: { type: string }) => (action.type === 'revised' ? state + 1 : state) },
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
