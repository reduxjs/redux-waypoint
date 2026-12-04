import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import ProjectNote from '../components/ProjectNote'

export default function Note({ params }: RouteProps<typeof import('./note.server')>) {
  return (
    <section>
      <h2>Latest note</h2>
      <Link to="/notes/alpha">All project notes</Link>
      <ProjectNote projectId={params.id ?? 'alpha'} />
    </section>
  )
}
