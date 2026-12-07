import type { RouteProps } from '@reduxjs/waypoint'

import ProjectNote from '../components/ProjectNote'

/** An explicit Server Component that renders a managed component. */
export default function Note({ params }: RouteProps<typeof import('./note.server')>) {
  return (
    <section>
      <h1>Latest note</h1>
      <ProjectNote projectId={params.id ?? 'alpha'} />
    </section>
  )
}
