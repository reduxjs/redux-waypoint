import type { ComponentLoaderArgs, ComponentProps, PendingProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { libraryApi } from '../library-api'

type Module = typeof import('./BookCard')
type Inputs = { id: string }

/** The lookup runs on the server, for the document or for the card's own request. */
export function loader({ props, store }: ComponentLoaderArgs<Inputs, AppStore>) {
  if (typeof props.id !== 'string' || !props.id) throw new Error('Invalid book ID')

  const lookup = store.dispatch(libraryApi.endpoints.getBook.initiate(props.id))

  return { found: lookup.unwrap().then(() => {}) }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  read(loaderData.found)

  return { book: libraryApi.endpoints.getBook.select(props.id)(state).data }
}

export function Pending({ id }: PendingProps<Inputs>) {
  return <p role="status">{`Loading ${id}`}</p>
}

export default function BookCard({ id, data }: ComponentProps<Module, Inputs>) {
  return <article aria-label={`Card ${id}`}>{data.book && `${data.book.title} for ${data.book.reader}`}</article>
}
