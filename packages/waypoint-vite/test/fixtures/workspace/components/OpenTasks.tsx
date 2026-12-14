import type { ComponentLoaderArgs, ComponentProps, ErrorBoundaryProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { projectsApi } from '../projects-api'
import { checkProjectId } from '../projects.server'

type Module = typeof import('./OpenTasks')
type Inputs = { projectId: string }

export function loader({ props, store }: ComponentLoaderArgs<Inputs, AppStore>) {
  checkProjectId(props.projectId)

  const request = store.dispatch(projectsApi.endpoints.getProjectSummary.initiate(props.projectId))

  // Unwrapping rejects the field when the query fails, so this component shows its ErrorBoundary with a retry.
  return { tasksLoaded: request.unwrap().then(() => {}) }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  read(loaderData.tasksLoaded)
  const summary = projectsApi.endpoints.getProjectSummary.select(props.projectId)(state)

  return { openTasks: summary.data?.openTasks }
}

export function Pending() {
  return <p id="open-tasks-pending">Loading open tasks</p>
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps<Inputs>) {
  return (
    <p role="alert" id="open-tasks-error">
      Open tasks unavailable
      {retry && <button onClick={retry}>Retry open tasks</button>}
    </p>
  )
}

export default function OpenTasks({ data }: ComponentProps<Module, Inputs>) {
  return <p id="open-tasks-component">Component: {data.openTasks} open tasks</p>
}
