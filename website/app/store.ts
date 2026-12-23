// Excerpt
import { defineStore } from '@reduxjs/waypoint'

import { cursors } from './components/cursors/slice'

const createStore = defineStore({
  reducer: { cursors: cursors.reducer },
})

export default createStore
// End

export type AppState = ReturnType<ReturnType<typeof createStore>['getState']>
