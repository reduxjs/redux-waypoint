import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { Link } from '@reduxjs/waypoint'

import OpenTasks from '../components/OpenTasks'
import { projectsApi, useGetProjectSummaryQuery } from '../projects-api'

type Module = typeof import('./summary')

export function loader({ params, store }: LoaderArgs<Module, AppStore>) {
  const id = params.id
  if (!id) throw new Error('Expected a project ID')

  const request = store.dispatch(projectsApi.endpoints.getProjectSummary.initiate(id))
  return { id, summaryLoaded: request.then(() => {}) }
}

/** The selector waits for the query, then reads its entry, which may be a failure without data. */
export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summaryLoaded)
  const summary = projectsApi.endpoints.getProjectSummary.select(loaderData.id)(state)

  return { projectId: loaderData.id, openTasks: summary.data?.openTasks }
}

export function Pending() {
  return <p id="summary-pending">Loading summary</p>
}

export default function Summary({ data }: RouteProps<Module>) {
  // The hook takes the loader's argument, so it reuses the delivered entry. Unlike data, currentData never shows another
  // project's result.
  const { currentData, isFetching } = useGetProjectSummaryQuery(data.projectId)

  return (
    <section aria-label="Project summary">
      {data.openTasks === undefined ? (
        <p id="summary-failed">Summary unavailable</p>
      ) : (
        <p id="open-tasks">{data.openTasks} open tasks</p>
      )}
      <p id="summary-hook">
        Query hook: {currentData ? `${currentData.openTasks} open tasks` : 'no data'}
        {currentData && isFetching && ' (refreshing)'}
      </p>
      <OpenTasks projectId={data.projectId} />
      <nav aria-label="Project summaries">
        <Link to="/projects/:id/summary" params={{ id: 'alpha' }}>
          Alpha summary
        </Link>
        <Link to="/projects/:id/summary" params={{ id: 'beta' }}>
          Beta summary
        </Link>
      </nav>
    </section>
  )
}
