import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'
import { use } from 'react'

type Module = typeof import('./project-members')
type Project = typeof import('./parent-project')

export function select(_state: unknown, { routeData }: SelectArgs<Module>) {
  const { params, search } = routeData<Project>('/projects/:id')
  return { projectId: Number(params.id), compare: typeof search.compare === 'string' ? search.compare : 'none' }
}

export default function ProjectMembers({ data }: RouteProps<Module>) {
  const project = useRouteData<Project>('/projects/:id')

  return (
    <section>
      <h2>
        Members of {project.data.name} ({data.projectId.toFixed()})
      </h2>
      <p>Latest: {use(project.loaderData.update).description}</p>
    </section>
  )
}
