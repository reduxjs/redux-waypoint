import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readOpenTasks } from './reads.server'

type Module = typeof import('./project')

export function loader({ params, request }: LoaderArgs<Module>) {
  return { name: `Project ${params.project}`, openTasks: readOpenTasks(`project-${params.project}`, request.signal) }
}

export function Pending() {
  return <p id="project-pending">Loading the project</p>
}

/** It sits between two occurrences of the area and has no ErrorBoundary, so the outer area shows its failure. */
export default function Project({ data, children }: RouteProps<Module>) {
  return (
    <article id="project">
      <h2>{data.name}</h2>
      {children}
    </article>
  )
}
