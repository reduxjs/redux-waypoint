import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

type Module = typeof import('./deferred-revision')

export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  const revised = fetch(new URL('/release', request.url), { signal: request.signal }).then(() => {
    store.dispatch({ type: 'revised' })
  })

  return { revised }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.revised)

  return { revision: state.revision }
}

export default function DeferredRevision({ data }: RouteProps<Module>) {
  return <p>{`Selected ${data.revision}`}</p>
}
