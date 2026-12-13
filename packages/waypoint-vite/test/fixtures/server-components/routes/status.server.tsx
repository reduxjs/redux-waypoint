import type { RouteProps } from '@reduxjs/waypoint'

import { Activity } from '../components/Activity.server'
import ProjectStatus from '../components/ProjectStatus'

type Module = typeof import('./status.server')

/** The activity is the status's content, but it doesn't wait for the status's loader. */
export default function Status({ params }: RouteProps<Module>) {
  if (!params.id) throw new Error('Missing project ID')

  return (
    <ProjectStatus project={params.id}>
      <Activity id={params.id} />
    </ProjectStatus>
  )
}
