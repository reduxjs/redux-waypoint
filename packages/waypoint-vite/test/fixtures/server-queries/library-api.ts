import type { BaseQueryApi } from '@reduxjs/toolkit/query/react'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import { createContextKey } from '@reduxjs/waypoint'

/** A book as one reader sees it. `lookups` counts the shelf's reads of it for that reader. */
export type Book = { id: string; title: string; reader: string; lookups: number; borrowed: boolean }

/**
 * The signed-in reader's shelf, which only the server can open. `shelf.server.ts` implements this interface, so the
 * browser never loads that module or its data.
 */
export interface Shelf {
  find(id: string): Promise<Book | undefined>
  borrow(id: string): Promise<void>
}

/** Application middleware sets each request's shelf. A key has no value, so the browser can import it. */
export const shelf = createContextKey<Shelf>('shelf')

/** The store's thunk extra argument. Only the stores of server requests have a shelf. */
export type LibraryExtra = { shelf: Shelf | undefined }

/** `SERVER_ONLY` answers a query that runs where there's no shelf, such as a refetch in the browser. */
export type LibraryError = { status: 404 } | { status: 'SERVER_ONLY'; error: string }

const shelfOf = (api: BaseQueryApi) => (api.extra as LibraryExtra).shelf

export const libraryApi = createApi({
  reducerPath: 'libraryApi',
  baseQuery: fakeBaseQuery<LibraryError>(),
  endpoints: (build) => ({
    getBook: build.query<Book, string>({
      async queryFn(id, api) {
        const reading = shelfOf(api)
        if (!reading) return { error: { status: 'SERVER_ONLY', error: `"${api.endpoint}" runs only on the server.` } }

        const book = await reading.find(id)
        return book ? { data: book } : { error: { status: 404 } }
      },
    }),
    // An ordinary endpoint runs wherever its query starts, as before.
    whereAmI: build.query<string, void>({
      queryFn: () => ({ data: 'document' in globalThis ? 'browser' : 'server' }),
    }),
  }),
})

export const { useGetBookQuery, useWhereAmIQuery } = libraryApi
