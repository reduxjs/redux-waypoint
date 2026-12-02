import type { ErrorProps, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Suspense, use } from 'react'

import { findProject } from '../../../projects.server'

export function loader({ params, request }: LoaderArgs<typeof import('./index')>) {
  const demo = new URL(request.url).searchParams.get('demo')
  return { project: findProject(params.projectId, demo) }
}

export function Pending() {
  return <p>Loading project details…</p>
}

export function Error({ error }: ErrorProps) {
  return (
    <section>
      <h2>Project unavailable</h2>
      <p>{error.message}</p>
    </section>
  )
}

function ProjectUpdate({ update }: { update: Promise<string> }) {
  return <p>{use(update)}</p>
}

export default function Project({ data }: RouteProps<typeof import('./index')>) {
  if (!data.project) return <h2>Unknown project</h2>

  return (
    <section>
      <h2>{data.project.name}</h2>
      <p>{data.project.description}</p>
      <Suspense fallback={<p>Loading latest update…</p>}>
        <ProjectUpdate update={data.project.update} />
      </Suspense>
    </section>
  )
}
