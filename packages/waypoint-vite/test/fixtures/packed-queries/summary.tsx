import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../packed-store'

import { summaryApi, useGetSummaryQuery } from '../packed-store'

type Module = typeof import('./summary')

export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const request = store.dispatch(summaryApi.endpoints.getSummary.initiate())

  return { summaryLoaded: request.then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summaryLoaded)

  return { source: summaryApi.endpoints.getSummary.select()(state).data?.source }
}

export default function Summary({ data }: RouteProps<Module>) {
  const summary = useGetSummaryQuery()

  return <p>{`Selected from ${data.source}, hook from ${summary.data?.source ?? 'nowhere'}`}</p>
}
