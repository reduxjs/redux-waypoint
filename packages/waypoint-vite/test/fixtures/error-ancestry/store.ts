import { defineStore } from '@reduxjs/waypoint'

// The routes read their data from loaders, so the store has only Waypoint’s own state.
const createStore = defineStore({ reducer: {} })

export default createStore
