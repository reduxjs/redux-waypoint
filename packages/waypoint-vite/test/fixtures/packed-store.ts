import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { defineStore } from '@reduxjs/waypoint'

type Summary = { source: 'browser' | 'server' }

export const summaryApi = createApi({
  reducerPath: 'summaryApi',
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    // The result names the environment that ran the query, so a page can show where its cache entry came from.
    getSummary: build.query<Summary, void>({
      queryFn: () => ({ data: { source: 'document' in globalThis ? 'browser' : 'server' } }),
    }),
  }),
})

export const { useGetSummaryQuery } = summaryApi

const createStore = defineStore({
  reducer: { [summaryApi.reducerPath]: summaryApi.reducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(summaryApi.middleware),
  apis: [summaryApi],
})

// @ts-expect-error Each API in `apis` needs a reducer under its reducer path.
void (() => defineStore({ apis: [summaryApi] }))

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
