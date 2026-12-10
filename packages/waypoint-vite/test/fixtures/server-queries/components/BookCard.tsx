import type { ComponentProps, LoaderArgs, PendingProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import * as v from 'valibot'

import { libraryApi } from '../library-api'

type Module = typeof import('./BookCard')

/** With a props schema, the browser can load a card that the page didn't render. */
export const props = v.strictObject({ id: v.string() })

/** The lookup runs on the server, for the document or for the card's own request. */
export function loader({ props, store }: LoaderArgs<Module, AppStore>) {
  const lookup = store.dispatch(libraryApi.endpoints.getBook.initiate(props.id))

  return { found: lookup.unwrap().then(() => {}) }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module>) {
  read(loaderData.found)

  return { book: libraryApi.endpoints.getBook.select(props.id)(state).data }
}

export function Pending({ id }: PendingProps<Module>) {
  return <p role="status">{`Loading ${id}`}</p>
}

export default function BookCard({ id, data }: ComponentProps<Module>) {
  return <article aria-label={`Card ${id}`}>{data.book && `${data.book.title} for ${data.book.reader}`}</article>
}
