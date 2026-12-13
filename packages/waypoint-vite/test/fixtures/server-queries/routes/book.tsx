import type { ActionArgs, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { action, useRevalidate } from '@reduxjs/waypoint'
import { useState } from 'react'
import * as v from 'valibot'

import { libraryApi, shelf, useGetBookQuery, useWhereAmIQuery } from '../library-api'

type Module = typeof import('./book')

/** Look the book up on the server. Waypoint delivers the settled entry to the browser's cache. */
export function loader({ params, store }: LoaderArgs<Module, AppStore>) {
  if (!params.id) throw new Error('Missing book ID')

  const lookup = store.dispatch(libraryApi.endpoints.getBook.initiate(params.id))

  return { id: params.id, found: lookup.then(() => {}) }
}

/** Show the page once the lookup is in the cache, so the view's hook finds it there. */
export function select(_state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.found)

  return {}
}

export const actions = {
  /** Check that the book exists with the same query, then borrow it. The page loads again afterward. */
  borrow: action({
    input: v.object({}),
    async handler(_input, { params, store, context }: ActionArgs<Module, AppStore>) {
      if (!params.id) throw new Error('Missing book ID')

      const book = await store.dispatch(libraryApi.endpoints.getBook.initiate(params.id)).unwrap()

      await context.get(shelf).borrow(book.id)
    },
  }),
}

/** A book that no loader looked up, so only the browser could start its query. */
function Peek() {
  const { data, error, isLoading } = useGetBookQuery('gamma')
  const { data: ranIn } = useWhereAmIQuery()

  const gamma = isLoading ? 'loading' : (data?.title ?? (error && 'status' in error ? error.status : 'nothing'))

  return <p id="peek">{`Gamma: ${gamma}. Ordinary query ran in the ${ranIn ?? '…'}.`}</p>
}

export default function BookPage({ loaderData, actions }: RouteProps<Module>) {
  const { data: book, error, refetch } = useGetBookQuery(loaderData.id)
  const revalidate = useRevalidate()
  const [peeking, setPeeking] = useState(false)

  return (
    <>
      <p id="book">
        {book && `${book.title} for ${book.reader}, lookup ${book.lookups}${book.borrowed ? ', borrowed' : ''}`}
      </p>
      <p id="book-error">{error && 'status' in error ? `Error: ${error.status}` : 'No error'}</p>
      <button onClick={() => refetch()}>Refetch</button>
      <button onClick={revalidate}>Refresh</button>
      <button onClick={() => actions.borrow({})}>Borrow</button>
      <button onClick={() => setPeeking(true)}>Peek at gamma</button>
      {peeking && <Peek />}
    </>
  )
}
