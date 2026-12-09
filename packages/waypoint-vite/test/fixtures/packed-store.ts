import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { createContextKey, defineStore } from '@reduxjs/waypoint'

type Summary = { source: 'browser' | 'server' }

/** The packed middleware implements the archive for each request, so only the server build has its code. */
export interface SummaryArchive {
  read(): Promise<string>
}

export const summaryArchive = createContextKey<SummaryArchive>('summary archive')

/** Only the stores of server requests have the archive. */
type SummaryExtra = { archive: SummaryArchive | undefined }

type SummaryError = { status: 'SERVER_ONLY'; error: string }

export const summaryApi = createApi({
  reducerPath: 'summaryApi',
  baseQuery: fakeBaseQuery<SummaryError>(),
  endpoints: (build) => ({
    // The result names the environment that ran the query, so a page can show where its cache entry came from.
    getSummary: build.query<Summary, void>({
      queryFn: () => ({ data: { source: 'document' in globalThis ? 'browser' : 'server' } }),
    }),
    getArchived: build.query<string, void>({
      async queryFn(_arg, { extra, endpoint }) {
        const { archive } = extra as SummaryExtra
        if (!archive) return { error: { status: 'SERVER_ONLY', error: `"${endpoint}" runs only on the server.` } }

        return { data: await archive.read() }
      },
    }),
  }),
})

export const { useGetSummaryQuery } = summaryApi

const createStore = defineStore({
  reducer: { [summaryApi.reducerPath]: summaryApi.reducer },
  middleware: (getDefaultMiddleware, context) => {
    const extraArgument: SummaryExtra = { archive: context?.get(summaryArchive) }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(summaryApi.middleware)
  },
  apis: [summaryApi],
})

// @ts-expect-error Each API in `apis` needs a reducer under its reducer path.
void (() => defineStore({ apis: [summaryApi] }))

// @ts-expect-error The browser selects a server-only entry by the endpoint's own argument type.
void (() => summaryApi.endpoints.getArchived.select('today'))

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
