import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readOpenTasks } from './reads.server'

type Module = typeof import('./board')

export function loader({ params, request }: LoaderArgs<Module>) {
  return { openTasks: readOpenTasks(`board-${params.team}`, request.signal) }
}

export function Pending() {
  return <p id="board-pending">Loading the board</p>
}

/** It has a Pending view but no ErrorBoundary, so the section’s ErrorBoundary shows its failure. */
export default function Board({ data }: RouteProps<Module>) {
  return <p id="board">{data.openTasks} open cards</p>
}
