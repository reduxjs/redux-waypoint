import type { LoaderArgs } from '@reduxjs/waypoint'

import type { ProductsExtra } from './products-api'

import { defineStore } from '@reduxjs/waypoint'

import { catalog, productsApi } from './products-api'

const createStore = defineStore({
  reducer: { [productsApi.reducerPath]: productsApi.reducer },
  middleware(getDefaultMiddleware, context) {
    // Only the stores of server requests receive the request context, so only their queries can read the catalog.
    const extraArgument: ProductsExtra = { catalog: context?.get(catalog) }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(productsApi.middleware)
  },
  apis: [productsApi],
})

export default createStore

type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>

export type AppLoaderArgs<Module, Inputs extends object = never> = LoaderArgs<Module, AppStore, Inputs>
