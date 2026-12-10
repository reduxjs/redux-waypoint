import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../packed-store'

import { archiveApi, summaryApi, useGetSummaryQuery } from '../packed-store'

type Module = typeof import('./summary')

export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const summary = store.dispatch(summaryApi.endpoints.getSummary.initiate())
  const archived = store.dispatch(archiveApi.endpoints.getArchived.initiate())

  return { summaryLoaded: Promise.all([summary, archived]).then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summaryLoaded)

  return {
    source: summaryApi.endpoints.getSummary.select()(state).data?.source,
    archived: archiveApi.endpoints.getArchived.select()(state).data,
  }
}

export default function Summary({ data }: RouteProps<Module>) {
  const summary = useGetSummaryQuery()
  // The browser reads the entry that the loader delivered. A query that it ran itself would fail with this error.
  const { error } = archiveApi.endpoints.getArchived.useQueryState()
  const failure = error && 'status' in error ? error.error : error?.message

  return (
    <p>{`Selected from ${data.source}, hook from ${summary.data?.source ?? 'nowhere'}, archived ${data.archived ?? failure}`}</p>
  )
}
