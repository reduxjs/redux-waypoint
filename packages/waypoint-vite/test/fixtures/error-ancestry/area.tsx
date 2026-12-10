import type { RouteProps } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'

type Team = typeof import('./team')
type Project = typeof import('./project')

/**
 * Name a route above this view, or say why it can’t read it. The area occurs below the team and again below the
 * project, and each occurrence’s ErrorBoundary reads the same routes every time it renders.
 */
function reach(read: () => { data: { name: string } }) {
  try {
    return `reads ${read().data.name}`
  } catch (error) {
    return error instanceof Error ? error.message : 'fails'
  }
}

/**
 * Each occurrence of this pathless layout shares the pattern of the route above it. Its ErrorBoundary reads only the
 * routes above the occurrence that shows it, wherever the failure happens below.
 */
export function ErrorBoundary() {
  const team = reach(() => useRouteData<Team>('/teams/:team'))
  const project = reach(() => useRouteData<Project>('/teams/:team/projects/:project'))

  return (
    <section className="area-error">
      <p className="area-team">Team: {team}</p>
      <p className="area-project">Project: {project}</p>
    </section>
  )
}

export default function Area({ children }: RouteProps<typeof import('./area')>) {
  return <div className="area">{children}</div>
}
