import type { LibraryExtra } from './library-api'

import { defineStore } from '@reduxjs/waypoint'

import { libraryApi, shelf } from './library-api'

const createStore = defineStore({
  reducer: { [libraryApi.reducerPath]: libraryApi.reducer },
  middleware(getDefaultMiddleware, context) {
    // Only the stores of server requests receive the request context, so only their queries can open a shelf.
    const extraArgument: LibraryExtra = { shelf: context?.get(shelf) }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(libraryApi.middleware)
  },
  apis: [libraryApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
