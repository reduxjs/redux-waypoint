import { defineStore } from '@reduxjs/waypoint'

import { libraryApi } from './library-api'

const createStore = defineStore({ apis: [libraryApi] })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
