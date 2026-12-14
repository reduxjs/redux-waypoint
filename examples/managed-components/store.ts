import { defineStore } from '@reduxjs/waypoint'

import { productsApi } from './products-api'

const createStore = defineStore({ apis: [productsApi] })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
