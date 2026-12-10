import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readOpenTasks } from './reads.server'

type Module = typeof import('./tasks')

export function loader({ params, request }: LoaderArgs<Module>) {
  return { openTasks: readOpenTasks(`tasks-${params.project}`, request.signal) }
}

export function Pending() {
  return <p id="tasks-pending">Loading the tasks</p>
}

/** It has a Pending view but no ErrorBoundary, so the inner area’s ErrorBoundary shows its failure. */
export default function Tasks({ data }: RouteProps<Module>) {
  return <p id="tasks">{data.openTasks} tasks</p>
}
