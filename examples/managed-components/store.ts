import { defineStore } from '@reduxjs/waypoint'

import { productsApi } from './products-api'

const createStore = defineStore({
  reducer: { [productsApi.reducerPath]: productsApi.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(productsApi.middleware),
  apis: [productsApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>
