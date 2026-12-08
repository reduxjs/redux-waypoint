import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from '../presentation-store'

type Module = typeof import('./revised')

/**
 * The selector waits for a change that the loader dispatches while the page renders, so the page's shell needs the
 * update frame with that change.
 */
export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  async function revise() {
    await fetch(new URL('/projects/revised/detail', process.env.PROJECT_SERVICE_ORIGIN), { signal: request.signal })
    store.dispatch({ type: 'revised' })
  }

  return { revised: revise() }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.revised)

  return { revision: state.revision }
}

export default function Revised({ data }: RouteProps<Module>) {
  return <h1>{`Revision ${data.revision}`}</h1>
}
