import { defineStore } from '@reduxjs/waypoint'

// The pages keep their browser state in React, so the store has only Waypoint’s own state.
const createStore = defineStore({ reducer: {} })

export default createStore
export type AppStore = ReturnType<typeof createStore>
export type State = ReturnType<AppStore['getState']>
