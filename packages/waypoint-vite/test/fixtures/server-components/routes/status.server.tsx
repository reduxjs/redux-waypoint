import type { RouteProps } from '@reduxjs/waypoint'

import * as v from 'valibot'

import { Activity } from '../components/Activity.server'
import ProjectStatus from '../components/ProjectStatus'

type Module = typeof import('./status.server')

export const params = v.object({ id: v.string() })

/** The activity is the status's content, but it doesn't wait for the status's loader. */
export default function Status({ params }: RouteProps<Module>) {
  return (
    <ProjectStatus project={params.id}>
      <Activity id={params.id} />
    </ProjectStatus>
  )
}
