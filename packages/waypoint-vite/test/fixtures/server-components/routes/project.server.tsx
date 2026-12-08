import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { Suspense } from 'react'
import * as v from 'valibot'

import { Activity } from '../components/Activity.server'
import { ProjectHeading } from '../components/ProjectHeading.server'

type Module = typeof import('./project.server')

export const params = v.object({ id: v.string() })

/** Reusable Server Components in a server route. The activity streams into its own Suspense boundary. */
export default function Project({ params }: RouteProps<Module>) {
  return (
    <article>
      <ProjectHeading id={params.id} />
      <Suspense fallback={<p id="activity-pending">Loading activity</p>}>
        <Activity id={params.id} />
      </Suspense>
      <Link to="/panels/:id" params={{ id: params.id }}>
        Panels
      </Link>
    </article>
  )
}
