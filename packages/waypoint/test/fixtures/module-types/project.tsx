import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./project')

export function loader({ request, params }: LoaderArgs<Module>) {
  const projectId = params.projectId
  if (projectId === undefined) throw new Error('Missing project ID')

  const url = new URL(request.url)
  return { project: Promise.resolve({ id: projectId }), showArchived: url.searchParams.get('archived') === 'true' }
}

export default function Project({ data, children }: RouteProps<Module>) {
  return (
    <section>
      <h1>{data.project.id}</h1>
      {children}
    </section>
  )
}
