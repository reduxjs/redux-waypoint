import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './store'

import { useSelector } from 'react-redux'

import { readUpstream } from './upstream'

type Module = typeof import('./cards')

/** The cards reach the view only through the store, after the loader dispatches them. */
export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  return {
    loaded: readUpstream(request, '/cards').then((cards) => {
      store.dispatch({ type: 'cardsLoaded', cards })
    }),
  }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.loaded)
  return { cards: state.cards }
}

export function Pending() {
  return <p id="cards-pending">Loading cards</p>
}

export default function Cards({ data, children }: RouteProps<Module>) {
  const stored = useSelector((state: State) => state.cards)

  return (
    <section id="cards">
      <p>
        Selected {data.cards}, store {stored}
      </p>
      {children}
    </section>
  )
}
