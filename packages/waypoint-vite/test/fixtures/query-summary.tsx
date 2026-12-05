import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './query-store'

import { projectsApi } from './query-store'

type Module = typeof import('./query-summary')

export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const { initiate } = projectsApi.endpoints.getSummary

  store.dispatch({ type: 'visited' })
  store.dispatch(initiate('held'))
  const settled = [store.dispatch(initiate('alpha')), store.dispatch(initiate('missing'))]

  return { summariesLoaded: Promise.all(settled).then(() => {}) }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summariesLoaded)

  return { openTasks: projectsApi.endpoints.getSummary.select('alpha')(state).data?.openTasks }
}

export default function Summary({ data }: RouteProps<Module>) {
  return <p>{`Open tasks ${data.openTasks}`}</p>
}
