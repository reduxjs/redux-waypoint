import type { ErrorProps, LoaderArgs, PendingProps, RouteProps } from '@reduxjs/waypoint'

import { Suspense, use } from 'react'
import * as v from 'valibot'

import { findProject } from '../../../projects.server'

type Module = typeof import('./index')

export const params = v.object({ projectId: v.pipe(v.string(), v.maxLength(80), v.normalize('NFC')) })
export const search = v.object({ demo: v.optional(v.picklist(['normal', 'slow', 'error']), 'normal') })

export function loader({ params, search }: LoaderArgs<Module>) {
  return { project: findProject(params.projectId, search.demo) }
}

export function Pending({ params }: PendingProps<Module>) {
  return (
    <p role="status" aria-label={`Loading project ${params.projectId}`}>
      Loading project details…
    </p>
  )
}

export function Error({ error, params }: ErrorProps<Module>) {
  return (
    <section aria-label={`Project ${params.projectId}`}>
      <h2>Project unavailable</h2>
      <p>{error.message}</p>
    </section>
  )
}

function ProjectUpdate({ update }: { update: Promise<string> }) {
  return <p>{use(update)}</p>
}

export default function Project({ data }: RouteProps<Module>) {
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
