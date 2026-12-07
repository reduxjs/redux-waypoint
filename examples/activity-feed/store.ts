import type { FeedExtra } from './feed-api'

import { defineStore } from '@reduxjs/waypoint'

import { apiOrigin, feedApi } from './feed-api'

const createStore = defineStore({
  reducer: { [feedApi.reducerPath]: feedApi.reducer },
  middleware(getDefaultMiddleware, context) {
    // Only server stores receive the request context. In the browser the origin stays empty, so requests are relative.
    const extraArgument: FeedExtra = { origin: context?.get(apiOrigin) ?? '' }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(feedApi.middleware)
  },
  apis: [feedApi],
})

export default createStore

export type AppStore = ReturnType<typeof createStore>
