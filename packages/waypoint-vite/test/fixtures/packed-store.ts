import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { createContextKey, defineStore, requestContext } from '@reduxjs/waypoint'

type Summary = { source: 'browser' | 'server' }

/** The packed middleware implements the archive for each request, so only the server build has its code. */
export interface SummaryArchive {
  read(): Promise<string>
}

export const summaryArchive = createContextKey<SummaryArchive>('summary archive')

type SummaryError = { status: 'SERVER_ONLY'; error: string }

export const summaryApi = createApi({
  reducerPath: 'summaryApi',
  baseQuery: fakeBaseQuery<SummaryError>(),
  endpoints: (build) => ({
    // The result names the environment that ran the query, so a page can show where its cache entry came from.
    getSummary: build.query<Summary, void>({
      queryFn: () => ({ data: { source: 'document' in globalThis ? 'browser' : 'server' } }),
    }),
  }),
})

export const archiveApi = createApi({
  reducerPath: 'archiveApi',
  baseQuery: fakeBaseQuery<SummaryError>(),
  endpoints: (build) => ({
    getArchived: build.query<string, void>({
      async queryFn(_arg, api) {
        const archive = requestContext(api)?.get(summaryArchive)
        if (!archive) return { error: { status: 'SERVER_ONLY', error: `"${api.endpoint}" runs only on the server.` } }

        return { data: await archive.read() }
      },
    }),
  }),
})

export const { useGetSummaryQuery } = summaryApi

const createStore = defineStore({ apis: [summaryApi, archiveApi] })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>

// Compile the same store against the packed browser and NodeNext declarations.
export function checkStore(store: AppStore) {
  const archive: SummaryArchive | undefined = store.dispatch((_dispatch, _getState, extra) =>
    extra?.get(summaryArchive),
  )

  // @ts-expect-error The thunk only has read access to the context.
  store.dispatch((_dispatch, _getState, extra) => extra?.set)
  // @ts-expect-error Only registered API slices and waypoint are in this store.
  void store.getState().missingApi
  // @ts-expect-error The browser selects a server-only entry by the endpoint's own argument type.
  archiveApi.endpoints.getArchived.select('today')

  return archive
}

// The same declarations preserve a custom extra when the application supplies one.
export function checkCustomExtra() {
  const createStore = defineStore({
    apis: [summaryApi],
    middleware: (defaults) => defaults({ thunk: { extraArgument: { locale: 'en' } } }),
  })
  const store = createStore({ pathname: '/', pattern: '/' })
  const locale: string = store.dispatch((_dispatch, _getState, extra) => extra.locale)
  const summary: Promise<Summary> = store.dispatch(summaryApi.endpoints.getSummary.initiate()).unwrap()

  // @ts-expect-error The default context isn't merged into the application's extra.
  store.dispatch((_dispatch, _getState, extra) => extra.get(summaryArchive))

  return { locale, summary }
}
