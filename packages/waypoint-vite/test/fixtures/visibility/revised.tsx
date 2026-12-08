import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore, State } from '../presentation-store'

type Module = typeof import('./revised')

/** The loader dispatches before the page renders, so the page waits for the update frame with that change. */
export async function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  await fetch(new URL('/projects/revised/detail', process.env.PROJECT_SERVICE_ORIGIN), { signal: request.signal })
  store.dispatch({ type: 'revised' })

  return {}
}

export function select(state: State) {
  return { revision: state.revision }
}

export default function Revised({ data }: RouteProps<Module>) {
  return <h1>{`Revision ${data.revision}`}</h1>
}
