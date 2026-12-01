import { defineStore } from '@reduxjs/waypoint'

const createStore = defineStore({
  reducer: {
    field: (state = 'cached', action: { type: string }) =>
      action.type.startsWith('choose/') ? action.type.slice(7) : state,
    omitChild: (state = false, action: { type: string }) => state || action.type === 'omitChild',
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
