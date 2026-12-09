import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { libraryApi } from '../library-api'

type Module = typeof import('./broken')

/** The shelf throws for this book, as a database driver does when it can't connect. */
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const lookup = store.dispatch(libraryApi.endpoints.getBook.initiate('broken'))

  return { found: lookup.then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.found)

  return { selected: libraryApi.endpoints.getBook.select('broken')(state).error }
}

export default function Broken({ data }: RouteProps<Module>) {
  const { error } = libraryApi.endpoints.getBook.useQueryState('broken')

  return (
    <>
      <p id="broken">{error && 'message' in error ? error.message : 'No message'}</p>
      <p id="selected">{JSON.stringify(data.selected)}</p>
    </>
  )
}
