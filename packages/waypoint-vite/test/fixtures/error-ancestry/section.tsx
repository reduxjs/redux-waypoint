import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'

import { readOpenTasks } from './reads.server'

type Module = typeof import('./section')
type Team = typeof import('./team')

export function loader({ params, request }: LoaderArgs<Module>) {
  return { openTasks: readOpenTasks(`section-${params.team}`, request.signal) }
}

/**
 * This pathless layout shares the team’s pattern, so only the routes above the layout name the team alone. The view
 * reads them in place of the layout and in place of a child that fails.
 */
export function ErrorBoundary() {
  const team = useRouteData<Team>('/teams/:team')

  return <p id="section-error">The section of {team.data.name} is unavailable</p>
}

export default function Section({ data, children }: RouteProps<Module>) {
  return (
    <section id="section">
      <p>{data.openTasks} open tasks in this section</p>
      {children}
    </section>
  )
}
