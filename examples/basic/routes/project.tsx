import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { findProject } from '../projects'

export async function loader({ params }: LoaderArgs<typeof import('./project')>) {
  const project = await findProject(params.projectId)
  return { project }
}

export default function Project({ data }: RouteProps<typeof import('./project')>) {
  if (!data.project) return <h2>Unknown project</h2>

  return (
    <section>
      <h2>{data.project.name}</h2>
      <p>{data.project.description}</p>
    </section>
  )
}
