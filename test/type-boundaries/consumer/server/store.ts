import { defineStore } from '@reduxjs/waypoint'

export const createStore = defineStore({ reducer: { compact: (state = false) => state } })
export type AppStore = ReturnType<typeof createStore>
