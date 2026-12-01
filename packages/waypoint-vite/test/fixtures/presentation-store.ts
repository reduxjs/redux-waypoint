import { defineStore } from '@reduxjs/waypoint'

const createStore = defineStore({
  reducer: {
    revision(state = 0, action: { type: string }) {
      if (action.type === 'edited') return 9
      return action.type === 'revised' ? state + 1 : state
    },
    title: (state = 'original', action: { type: string }) => (action.type === 'revised' ? 'loaded' : state),
    note: (state = '', action: { type: string }) => (action.type === 'edited' ? 'my note' : state),
  },
})

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
