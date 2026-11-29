import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./project')

interface ProjectDetails {
  project: Promise<{ id: string }>
  showArchived: boolean
}

function projectDetails(id: string, url: URL): ProjectDetails {
  return { project: Promise.resolve({ id }), showArchived: url.searchParams.get('archived') === 'true' }
}

export function loader({ request, params }: LoaderArgs<Module>) {
  const projectId = params.projectId
  if (projectId === undefined) throw new Error('Missing project ID')

  return projectDetails(projectId, new URL(request.url))
}

export default function Project({ data, children }: RouteProps<Module>) {
  return (
    <section>
      <h1>{data.project.id}</h1>
      {children}
    </section>
  )
}
