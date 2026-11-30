import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { configureStore } from '@reduxjs/toolkit'

import { readVisits, visits } from '../visits'

type Module = typeof import('./store-project')

function configureAppStore() {
  return configureStore({
    reducer: { visits: visits.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
  })
}

export type AppStore = ReturnType<typeof configureAppStore>

export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const previous = store.dispatch('readVisits')
  const current = store.dispatch((dispatch, getState) => {
    dispatch(visits.actions.increment())
    return getState().visits
  })
  return { previous, current }
}

export default function Project({ data }: RouteProps<Module>) {
  return <p>{data.current}</p>
}
