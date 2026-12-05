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

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.summaryLoaded)
  const summary = projectsApi.endpoints.getProjectSummary.select(loaderData.id)(state)

  return { projectId: loaderData.id, openTasks: summary.data?.openTasks }
}

export function Pending() {
  return <p id="summary-pending">Loading summary</p>
}

export default function Summary({ data }: RouteProps<Module>) {
  // Pass the loader's argument so the hook reuses the delivered entry. Unlike data, currentData never shows another
  // project's result.
  const { currentData, isFetching, refetch } = useGetProjectSummaryQuery(data.projectId)

  // isError is false while the hook retries a failure without a value, and a failed refetch keeps the older value, so
  // check for a value rather than isError.
  return (
    <section aria-label="Project summary">
      <h2>Summary</h2>
      {data.openTasks === undefined ? (
        <p id="summary-failed">Summary unavailable</p>
      ) : (
        <p id="open-tasks">{data.openTasks} open tasks</p>
      )}
      <p id="summary-hook">
        Query hook: {currentData ? `${currentData.openTasks} open tasks` : 'no data'}
        {currentData && isFetching && ' (refreshing)'}
      </p>
      <button onClick={refetch}>Refresh summary</button>
      <OpenTasks projectId={data.projectId} />
      <nav aria-label="Project summaries">
        <Link to="/projects/alpha/summary">Alpha summary</Link>
        {' · '}
        <Link to="/projects/beta/summary">Beta summary</Link>
        {' · '}
        <Link to="/projects/gamma/summary">Gamma summary</Link>
      </nav>
    </section>
  )
}
